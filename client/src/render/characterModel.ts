import * as THREE from "three";

/**
 * The stoker: the one crew model everyone wears (roles never change the look).
 *
 * Built in code as a single skinned geometry: every part is a low-poly primitive placed in
 * the rest pose (facing +Z, feet at y = 0) and tied to one or two bones. Parts near a knee,
 * elbow, neck or waist are split between the two bones so the joint bends smoothly. Facial
 * expressions are morph targets (per-vertex offsets blended by weight), so blinking and
 * emotions cost no extra draw call.
 */

export const BONES = {
  root: 0,
  pelvis: 1,
  spine: 2,
  head: 3,
  upperArmL: 4,
  foreArmL: 5,
  upperArmR: 6,
  foreArmR: 7,
  thighL: 8,
  shinL: 9,
  footL: 10,
  thighR: 11,
  shinR: 12,
  footR: 13,
} as const;
export type BoneName = keyof typeof BONES;

/** Bone pivots in the rest pose (model space). +X is the character's left. */
export const BONE_DEFS: { name: BoneName; parent: BoneName | null; at: [number, number, number] }[] = [
  { name: "root", parent: null, at: [0, 0, 0] },
  { name: "pelvis", parent: "root", at: [0, 0.92, 0] },
  { name: "spine", parent: "pelvis", at: [0, 1.0, 0] },
  { name: "head", parent: "spine", at: [0, 1.5, 0] },
  { name: "upperArmL", parent: "spine", at: [0.25, 1.4, 0] },
  { name: "foreArmL", parent: "upperArmL", at: [0.25, 1.12, 0] },
  { name: "upperArmR", parent: "spine", at: [-0.25, 1.4, 0] },
  { name: "foreArmR", parent: "upperArmR", at: [-0.25, 1.12, 0] },
  { name: "thighL", parent: "pelvis", at: [0.1, 0.9, 0] },
  { name: "shinL", parent: "thighL", at: [0.1, 0.48, 0] },
  { name: "footL", parent: "shinL", at: [0.1, 0.09, 0] },
  { name: "thighR", parent: "pelvis", at: [-0.1, 0.9, 0] },
  { name: "shinR", parent: "thighR", at: [-0.1, 0.48, 0] },
  { name: "footR", parent: "shinR", at: [-0.1, 0.09, 0] },
];

export const MORPHS = ["blink", "browFocus", "browWorry", "mouthOpen", "mouthO", "mouthGrit"] as const;
export type MorphName = (typeof MORPHS)[number];

/** Material slots: 0 = matte (cloth, skin, leather), 1 = shiny (brass, glass). */
export const MATTE = 0;
export const SHINY = 1;

const PALETTE = {
  skin: 0xc08a68,
  soot: 0x6e5444,
  shirt: 0x9a907e,
  trousers: 0x463d35,
  boots: 0x2a211b,
  leather: 0x6b4426,
  darkLeather: 0x3a281a,
  cap: 0x37322d,
  hair: 0x2b2019,
  eyeWhite: 0xe6ddcc,
  pupil: 0x16110d,
  mouth: 0x3b1a14,
  brass: 0xc9a05a,
  glass: 0x2e5f63,
};

type Weights = [BoneName, number][];
type Skin = BoneName | ((p: THREE.Vector3) => Weights);
/** Per-vertex morph offset; `box` is the part's rest bounding box. */
type MorphFn = (p: THREE.Vector3, box: THREE.Box3) => [number, number, number];

interface Part {
  color: number;
  /** Uses the slot accent colour instead of `color`. */
  accent?: boolean;
  shiny?: boolean;
  skin: Skin;
  morph?: Partial<Record<MorphName, MorphFn>>;
}

/** Blends `upper` (above the joint) into `lower` (below) across ±band around jointY. */
function joint(upper: BoneName, lower: BoneName, jointY: number, band = 0.05): (p: THREE.Vector3) => Weights {
  return (p) => {
    const t = THREE.MathUtils.clamp((p.y - (jointY - band)) / (2 * band), 0, 1);
    return [
      [upper, t],
      [lower, 1 - t],
    ];
  };
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

/** Vertical cylinder from y0 to y1. */
function cyl(rTop: number, rBot: number, y0: number, y1: number, x: number, z: number, radial = 8, hSeg = 1, sz = 1) {
  const g = new THREE.CylinderGeometry(rTop, rBot, y1 - y0, radial, hSeg);
  g.scale(1, 1, sz);
  g.translate(x, (y0 + y1) / 2, z);
  return g;
}

/** Short cylinder pointing forward (+Z), e.g. a goggle lens. */
function disc(r: number, depth: number, x: number, y: number, z: number, radial = 8) {
  const g = new THREE.CylinderGeometry(r, r, depth, radial);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

export interface CharacterGeometry {
  geometry: THREE.BufferGeometry;
  triangles: number;
}

/** Builds the stoker geometry with `accent` (the player's slot colour) on scarf, armband and cap band. */
export function buildStoker(accent: number): CharacterGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const skinIdx: number[] = [];
  const skinW: number[] = [];
  const morphs: number[][] = MORPHS.map(() => []);
  const indices: number[][] = [[], []];
  const p = new THREE.Vector3();
  const c = new THREE.Color();
  const bbox = new THREE.Box3();

  const add = (g: THREE.BufferGeometry, part: Part) => {
    const gp = g.getAttribute("position");
    const gn = g.getAttribute("normal");
    const base = pos.length / 3;
    g.computeBoundingBox();
    bbox.copy(g.boundingBox!);
    c.setHex(part.accent ? accent : part.color);
    for (let i = 0; i < gp.count; i++) {
      p.fromBufferAttribute(gp, i);
      pos.push(p.x, p.y, p.z);
      nor.push(gn.getX(i), gn.getY(i), gn.getZ(i));
      col.push(c.r, c.g, c.b);
      const w: Weights = typeof part.skin === "string" ? [[part.skin, 1]] : part.skin(p);
      for (let k = 0; k < 4; k++) {
        const wk = w[k];
        skinIdx.push(wk ? BONES[wk[0]] : 0);
        skinW.push(wk ? wk[1] : 0);
      }
      MORPHS.forEach((m, mi) => {
        const d = part.morph?.[m]?.(p, bbox) ?? [0, 0, 0];
        morphs[mi]!.push(d[0], d[1], d[2]);
      });
    }
    const list = indices[part.shiny ? SHINY : MATTE]!;
    const gi = g.getIndex();
    if (gi) for (let i = 0; i < gi.count; i++) list.push(base + gi.getX(i));
    else for (let i = 0; i < gp.count; i++) list.push(base + i);
    g.dispose();
  };

  const legSkin = (side: "L" | "R") => joint(side === "L" ? "thighL" : "thighR", side === "L" ? "shinL" : "shinR", 0.48, 0.06);
  const armSkin = (side: "L" | "R") =>
    joint(side === "L" ? "upperArmL" : "upperArmR", side === "L" ? "foreArmL" : "foreArmR", 1.12, 0.05);

  for (const side of ["L", "R"] as const) {
    const s = side === "L" ? 1 : -1;
    const foot = side === "L" ? "footL" : "footR";
    const fore = side === "L" ? "foreArmL" : "foreArmR";
    // Boots (toe cap + sole) and trousers bent at the knee.
    add(box(0.13, 0.13, 0.25, 0.1 * s, 0.065, 0.035), { color: PALETTE.boots, skin: foot });
    add(box(0.135, 0.03, 0.27, 0.1 * s, 0.015, 0.04), { color: PALETTE.darkLeather, skin: foot });
    add(cyl(0.065, 0.066, 0.12, 0.2, 0.1 * s, 0, 8), { color: PALETTE.boots, skin: side === "L" ? "shinL" : "shinR" });
    add(cyl(0.088, 0.064, 0.18, 0.93, 0.1 * s, 0, 8, 8), { color: PALETTE.trousers, skin: legSkin(side) });
    // Shirt sleeve rolled to the elbow, bare sooty forearm, leather glove.
    add(cyl(0.068, 0.06, 1.09, 1.43, 0.25 * s, 0, 8, 4), { color: PALETTE.shirt, skin: armSkin(side) });
    add(cyl(0.07, 0.07, 1.08, 1.13, 0.25 * s, 0, 8, 1), { color: PALETTE.shirt, skin: armSkin(side) });
    add(cyl(0.052, 0.045, 0.9, 1.1, 0.25 * s, 0, 8, 3), { color: PALETTE.soot, skin: armSkin(side) });
    add(box(0.08, 0.11, 0.08, 0.25 * s, 0.84, 0.005), { color: PALETTE.darkLeather, skin: fore });
    add(cyl(0.058, 0.058, 0.88, 0.94, 0.25 * s, 0, 8), { color: PALETTE.darkLeather, skin: fore });
  }
  // Player colour armband on the left arm.
  add(cyl(0.072, 0.072, 1.27, 1.32, 0.25, 0, 8), { color: 0, accent: true, skin: "upperArmL" });

  // Hips, torso, belt with a brass buckle.
  add(box(0.36, 0.17, 0.22, 0, 0.9, 0), { color: PALETTE.trousers, skin: "pelvis" });
  add(cyl(0.205, 0.175, 0.98, 1.45, 0, 0, 8, 3, 0.72), { color: PALETTE.shirt, skin: joint("spine", "pelvis", 1.02, 0.04) });
  add(cyl(0.182, 0.182, 0.97, 1.03, 0, 0, 8, 1, 0.75), { color: PALETTE.darkLeather, skin: "pelvis" });
  add(box(0.07, 0.055, 0.02, 0, 1.0, 0.14), { color: PALETTE.brass, shiny: true, skin: "pelvis" });
  // Shoulders.
  add(box(0.56, 0.1, 0.2, 0, 1.4, 0), { color: PALETTE.shirt, skin: "spine" });
  // Leather apron: bib on the chest, skirt on the hips, neck strap, brass rivets.
  add(box(0.28, 0.36, 0.025, 0, 1.2, 0.142), { color: PALETTE.leather, skin: "spine" });
  add(box(0.34, 0.3, 0.025, 0, 0.84, 0.14), { color: PALETTE.leather, skin: "pelvis" });
  add(box(0.03, 0.2, 0.15, 0.1, 1.45, 0.07, -0.35), { color: PALETTE.leather, skin: "spine" });
  add(box(0.03, 0.2, 0.15, -0.1, 1.45, 0.07, -0.35), { color: PALETTE.leather, skin: "spine" });
  for (const x of [-0.11, 0.11]) add(box(0.03, 0.03, 0.02, x, 1.36, 0.157), { color: PALETTE.brass, shiny: true, skin: "spine" });

  // Neck and the player colour neckerchief (knot in front).
  add(cyl(0.062, 0.068, 1.44, 1.56, 0, 0, 8, 2), { color: PALETTE.skin, skin: joint("head", "spine", 1.5, 0.03) });
  const scarf = new THREE.TorusGeometry(0.085, 0.035, 5, 10);
  scarf.rotateX(Math.PI / 2);
  scarf.translate(0, 1.47, 0.01);
  add(scarf, { color: 0, accent: true, skin: "spine" });
  add(box(0.07, 0.08, 0.04, 0, 1.4, 0.1, 0.4), { color: 0, accent: true, skin: "spine" });

  // Head: a slightly tapered block with ears, stubbly jaw and soot smudges.
  const H = 1.66;
  const F = 0.12; // front face z
  add(box(0.23, 0.26, 0.24, 0, H, 0), { color: PALETTE.skin, skin: "head" });
  add(box(0.2, 0.07, 0.03, 0, 1.565, F - 0.004), { color: PALETTE.soot, skin: "head" });
  for (const s of [-1, 1]) add(box(0.03, 0.06, 0.05, 0.125 * s, H, 0), { color: PALETTE.skin, skin: "head" });
  add(box(0.045, 0.03, 0.006, 0.075, 1.625, F + 0.002), { color: PALETTE.soot, skin: "head" });
  add(box(0.24, 0.09, 0.2, 0, 1.75, -0.03), { color: PALETTE.hair, skin: "head" });
  add(box(0.04, 0.06, 0.045, 0, 1.655, F + 0.02), { color: 0xa87458, skin: "head" });

  // Eyes, eyelids (blink), brows (focus / worry).
  const EY = 1.695;
  for (const s of [-1, 1]) {
    const ex = 0.052 * s;
    add(box(0.05, 0.036, 0.008, ex, EY, F + 0.004), { color: PALETTE.eyeWhite, skin: "head" });
    add(box(0.022, 0.026, 0.008, ex, EY - 0.002, F + 0.009), { color: PALETTE.pupil, skin: "head" });
    // The lid rests above the eye like a heavy brow ridge; blinking slides it down over the eye.
    add(box(0.058, 0.04, 0.01, ex, EY + 0.038, F + 0.014), {
      color: PALETTE.skin,
      skin: "head",
      morph: { blink: () => [0, -0.038, 0] },
    });
    add(box(0.066, 0.016, 0.012, ex, EY + 0.066, F + 0.02), {
      color: PALETTE.hair,
      skin: "head",
      morph: {
        // Inner end (towards x = 0) down = frown, up = worried.
        browFocus: (v) => [0, -0.022 * (1 - Math.abs(v.x) / 0.085), 0],
        browWorry: (v) => [0, 0.02 * (1 - Math.abs(v.x) / 0.085), 0],
      },
    });
  }

  // Moustache and mouth (open / "O" / gritted teeth).
  add(box(0.12, 0.026, 0.022, 0, 1.612, F + 0.008), { color: PALETTE.hair, skin: "head" });
  const MY = 1.583;
  add(box(0.07, 0.014, 0.008, 0, MY, F + 0.003), {
    color: PALETTE.mouth,
    skin: "head",
    morph: {
      mouthOpen: (v, b) => [0, v.y < (b.min.y + b.max.y) / 2 ? -0.03 : 0, 0],
      mouthO: (v, b) => [-v.x * 0.45, v.y < (b.min.y + b.max.y) / 2 ? -0.034 : 0.004, 0],
      mouthGrit: (v, b) => [v.x * 0.25, v.y < (b.min.y + b.max.y) / 2 ? -0.008 : 0.004, 0],
    },
  });

  // Flat cap: crown, brim, player colour band, goggles with brass rims and glass lenses.
  add(cyl(0.15, 0.142, 1.78, 1.84, 0, 0.005, 10, 1, 1.05), { color: PALETTE.cap, skin: "head" });
  add(cyl(0.12, 0.15, 1.84, 1.87, 0, 0.02, 10, 1, 1.05), { color: PALETTE.cap, skin: "head" });
  add(box(0.22, 0.022, 0.11, 0, 1.79, 0.16, 0.12), { color: PALETTE.cap, skin: "head" });
  add(cyl(0.147, 0.147, 1.785, 1.805, 0, 0.005, 10, 1, 1.05), { color: 0, accent: true, skin: "head" });
  add(cyl(0.151, 0.151, 1.815, 1.835, 0, 0.005, 10, 1, 1.05), { color: PALETTE.darkLeather, skin: "head" });
  for (const s of [-1, 1]) {
    add(disc(0.042, 0.035, 0.058 * s, 1.84, 0.14), { color: PALETTE.brass, shiny: true, skin: "head" });
    add(disc(0.031, 0.01, 0.058 * s, 1.84, 0.16), { color: PALETTE.glass, shiny: true, skin: "head" });
  }
  add(box(0.03, 0.015, 0.02, 0, 1.84, 0.14), { color: PALETTE.brass, shiny: true, skin: "head" });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIdx, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinW, 4));
  geometry.morphAttributes.position = morphs.map((m) => new THREE.Float32BufferAttribute(m, 3));
  geometry.morphTargetsRelative = true;
  const matte = indices[MATTE]!;
  const shiny = indices[SHINY]!;
  geometry.setIndex([...matte, ...shiny]);
  geometry.addGroup(0, matte.length, MATTE);
  geometry.addGroup(matte.length, shiny.length, SHINY);
  // Generous fixed bounds: animation (falling, arms up) moves vertices far from the rest pose.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2);
  return { geometry, triangles: (matte.length + shiny.length) / 3 };
}
