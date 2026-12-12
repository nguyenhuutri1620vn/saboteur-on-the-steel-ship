import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { FixedLoop } from "../core/fixedLoop";
import { quantizeAxis } from "../net/prediction";
import { createCameraDrag } from "../input/cameraDrag";
import { createJoystick } from "../input/joystick";
import { createKeyboard } from "../input/keyboard";
import { cameraRelativeMove, keyboardStick, strongerStick } from "../input/stick";
import { SHIP_LAYOUT, findLevel, spaceAt, type SpaceId } from "../physics/layout";
import { createCharacter } from "../render/character";
import { CameraConfig, applyDrag, backDirection, clampDistance, type OrbitCamera } from "../render/followCamera";
import { createShipEffects } from "../render/effects";
import { createNameTag } from "../render/nameTag";
import { createShipView } from "../render/shipView";
import { GameConfig } from "../shared/gameConfig";
import { encodeLook, type Role, type SabotageKind, type SabotageState, type TaskState } from "../shared/protocol";
import { mountMiniGame, type MiniGame } from "../tasks/miniGames";
import { createTaskController, type TaskLink } from "../tasks/taskController";
import { el } from "../ui/dom";
import { createShipMap } from "../ui/shipMap";
import { bellAvailable, fixStationAt, fixStations, killTarget, reportTarget } from "./actions";
import type { GameDriver } from "./driver";

export const SPACE_NAMES: Record<SpaceId, string> = {
  deck: "Open deck",
  bridge: "Bridge & engine room",
  hold: "Cargo hold",
};

/** Per-slot body colours for other players (blockout). */
const SLOT_COLORS = [0xd9a441, 0xc0504d, 0x6a8caf, 0x9b7bb8, 0x7fae6b, 0xe07a5f, 0xb0b0b0, 0x5f9ea0, 0xd2b48c, 0x8b6f47];

export interface GameHandle {
  /** Shows a message over the game (e.g. disconnected), or hides it with null. */
  setBanner(text: string | null): void;
  /** Server task list (TASK_STATE). */
  setTaskState(state: TaskState): void;
  /** Voyage bar, 0..100 (STATE_VOYAGE). */
  setVoyage(percent: number): void;
  /** Visual task effect (TASK_EFFECT). */
  playEffect(station: string): void;
  /** My secret role: saboteurs get the red button (the only HUD difference, §11). */
  setRole(role: Role): void;
  /** I was eliminated: ghost view, no red button, tasks continue (R2, R3). */
  setGhost(): void;
  /** A meeting is running (everyone holds still) or ended (fresh 15 s grace). */
  setMeeting(active: boolean): void;
  /** Active sabotages (STATE_SABOTAGE). */
  setSabotage(state: SabotageState): void;
  /** Same as tapping Leave: dispose and call onExit. */
  exit(): void;
  dispose(): void;
}

/** Requests the game view sends to the server. */
export interface GameLink extends TaskLink {
  kill(slot: number): void;
  report(bodySlot: number): void;
  bell(): void;
  sabotage(kind: SabotageKind): void;
  fix(station: string): void;
  valve(station: string, hold: boolean): void;
}

/** Sandbox: no server, so finished visual tasks play their effect locally. */
function sandboxLink(play: (station: string) => void): GameLink {
  return {
    start() {},
    cancel() {},
    complete(station) {
      if (station === "furnace" || station === "bow-turret") play(station);
    },
    kill() {},
    report() {},
    bell() {},
    sabotage() {},
    fix() {},
    valve() {},
  };
}

/**
 * The in-match screen: renderer, ship, characters, third-person camera, touch and
 * keyboard input, HUD. Positions come from the driver (local sandbox or network).
 */
export function startGame(root: HTMLElement, driver: GameDriver, onExit: () => void, gameLink?: GameLink): GameHandle {
  const layout = SHIP_LAYOUT;
  const canvas = el("canvas", { className: "game-canvas" });
  const left = el("div", { className: "touch-zone left" });
  const right = el("div", { className: "touch-zone right" });
  const spaceLabel = el("div", { className: "hud-space" });
  const fpsLabel = el("div", { className: "hud-fps" });
  const netLabel = el("div", { className: "hud-fps" });
  const banner = el("div", { className: "hud-banner", hidden: true });
  const exit = el("button", { type: "button", className: "hud-exit", textContent: "Leave" });
  const voyageFill = el("div", { className: "voyage-fill" });
  const voyageText = el("span", { className: "voyage-text", textContent: "Voyage 0%" });
  const voyage = el("div", { className: "hud-voyage" }, el("div", { className: "voyage-track" }, voyageFill), voyageText);
  const panelRoot = el("div", { className: "minigame-root" });
  const hud = el("div", { className: "hud" });
  // Landscape only: on a phone held upright this covers the whole game (CSS media query).
  const rotateHint = el(
    "div",
    { className: "rotate-overlay" },
    el("div", { className: "rotate-icon", textContent: "⟳" }),
    el("p", { textContent: "Rotate your phone to landscape to play" }),
  );
  const container = el("div", { className: "game" }, canvas, left, right, hud, panelRoot);
  // Outside the game container (its own stacking context) so it also covers meetings.
  root.append(container, rotateHint);
  const effects = createShipEffects(layout);
  const link = gameLink ?? sandboxLink((s) => effects.play(s));
  const tasks = createTaskController(panelRoot, link, layout);
  const shipMap = createShipMap(layout);
  const killButton = el("button", { type: "button", className: "hud-kill", textContent: "Eliminate", disabled: true });
  let saboteur = false;
  let ghost = false;
  let meeting = false;
  let bellUsed = false;
  let freezeInputs = 0;
  let killReadyAt = performance.now() + GameConfig.killGraceMs;
  let killSlot: number | null = null;
  let boilerEndsAt = 0;
  // Sabotage menu (saboteurs only, next to the red button).
  // Dev sandbox only: ?sandbox=1&dark=1 previews the power cut without a server.
  const previewDark = import.meta.env.DEV && !gameLink && new URLSearchParams(window.location.search).has("dark");
  let sabotage: SabotageState = { powerCut: previewDark, boiler: null };
  let sabotageReadyAt = performance.now() + GameConfig.sabotageGraceMs;
  let holdingValve: string | null = null;
  let fixGame: MiniGame | null = null;
  const closeFixGame = () => {
    fixGame?.dispose();
    fixGame = null;
  };
  const sabButton = el("button", { type: "button", className: "hud-sabotage", textContent: "Sabotage" });
  const sabMenu = el("div", { className: "sabotage-menu", hidden: true });
  const sabOptions: [SabotageKind, string][] = [
    ["S03", "Power cut"],
    ["S01", "Boiler explosion"],
  ];
  for (const [kind, label] of sabOptions) {
    const b = el("button", { type: "button", textContent: label });
    b.dataset.kind = kind;
    b.addEventListener("click", () => {
      link.sabotage(kind);
      sabMenu.hidden = true;
    });
    sabMenu.append(b);
  }
  sabButton.addEventListener("click", () => {
    sabMenu.hidden = !sabMenu.hidden;
  });
  const alert = el("div", { className: "hud-alert", hidden: true });
  killButton.addEventListener("click", () => {
    if (killSlot === null) return;
    link.kill(killSlot);
    // Same input count as the server's freeze, so prediction stays in step.
    freezeInputs = GameConfig.killFreezeInputs;
    killReadyAt = performance.now() + GameConfig.killCooldownMs;
  });
  hud.append(
    el("div", { className: "hud-top-left" }, spaceLabel, tasks.list, fpsLabel, netLabel),
    voyage,
    alert,
    el("div", { className: "hud-top-right" }, shipMap.button, exit),
    shipMap.panel,
    banner,
    tasks.action,
  );
  // Perf/net overlay: always in dev builds, in production only with ?stats=1 (phone checks
  // against the budget: ≤ 150 draw calls, ≤ 150k triangles, 30 FPS).
  const showStats = import.meta.env.DEV || new URLSearchParams(window.location.search).has("stats");
  fpsLabel.hidden = !showStats;
  netLabel.hidden = !showStats;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  // One shadow-casting light (the sun); only characters cast, floors receive.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87a7b3);
  scene.fog = new THREE.Fog(0x87a7b3, 40, 160);
  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 400);
  const sun = new THREE.DirectionalLight(0xffe2b8, 1.6);
  sun.position.set(20, 40, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -14;
  sun.shadow.camera.right = 14;
  sun.shadow.camera.top = 14;
  sun.shadow.camera.bottom = -14;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 90;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun.target);
  // A soft room reflection for metal (brass, glass): built once, used by shiny materials.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.environment = envMap;
  const hemi = new THREE.HemisphereLight(0xcfe6f0, 0x3a2e24, 1.2);
  scene.add(sun, hemi);
  const fog = scene.fog;
  // Power cut: the player's hand lantern (no shadows). Always in the scene so the
  // shader light count never changes; only its intensity follows the darkness.
  const lantern = new THREE.PointLight(0xffb066, 0, 7, 2);
  scene.add(lantern);
  const DAY_SKY = new THREE.Color(0x87a7b3);
  const NIGHT_DECK = new THREE.Color(0x0b1422);
  const NIGHT_INSIDE = new THREE.Color(0x050708);
  const SUN_DAY = new THREE.Color(0xffe2b8);
  const MOON = new THREE.Color(0x8fa8d8);
  const sky = scene.background as THREE.Color;
  let darkness = 0;

  const ship = createShipView(layout);
  scene.add(ship.group, effects.group);
  const me = createCharacter(0x3a8c8c);
  scene.add(me.object);

  const remotes = new Map<number, { character: ReturnType<typeof createCharacter>; tag: ReturnType<typeof createNameTag> }>();
  const remoteFor = (slot: number, name: string) => {
    let r = remotes.get(slot);
    if (!r) {
      r = { character: createCharacter(SLOT_COLORS[slot % SLOT_COLORS.length]!), tag: createNameTag(name) };
      r.tag.sprite.position.y = 2.2;
      r.character.object.add(r.tag.sprite);
      scene.add(r.character.object);
      remotes.set(slot, r);
    }
    return r;
  };
  const removeRemote = (slot: number) => {
    const r = remotes.get(slot);
    if (!r) return;
    scene.remove(r.character.object);
    r.character.dispose();
    r.tag.dispose();
    remotes.delete(slot);
  };

  const bodies = new Map<number, ReturnType<typeof createCharacter>>();
  // Bodies already lying there when the match view opens (rejoin) skip the fall.
  let firstFrame = true;
  let cam: OrbitCamera = { yaw: 0, pitch: (20 * Math.PI) / 180 };
  const keyboard = createKeyboard();
  const joystick = createJoystick(left);
  const drag = createCameraDrag(right);

  const loop = new FixedLoop(1 / GameConfig.tickHz, () => {
    const stick = strongerStick(joystick.stick, keyboardStick(keyboard.pressed));
    const move = cameraRelativeMove(stick, cam.yaw);
    let scale = tasks.speedScale();
    if (meeting || freezeInputs > 0) scale = 0;
    if (!meeting && freezeInputs > 0) freezeInputs--;
    driver.tick(quantizeAxis(move.x), quantizeAxis(move.z), encodeLook(cam.yaw), scale);
  });

  const raycaster = new THREE.Raycaster();
  const head = new THREE.Vector3();
  const back = new THREE.Vector3();
  const floorY = (level: string) => findLevel(layout, level)?.floorY ?? 0;

  const resize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
  };
  window.addEventListener("resize", resize);
  resize();

  let lastMs = performance.now();
  let fpsFrames = 0;
  let fpsSince = lastMs;
  let lastSpace = "";
  renderer.setAnimationLoop((nowMs: number) => {
    const dt = (nowMs - lastMs) / 1000;
    const frameDt = Math.min(dt, 0.1);
    const alpha = loop.advance(dt);
    lastMs = nowMs;
    const { dx, dy } = drag.take();
    cam = applyDrag(cam, dx, dy);

    const view = driver.me(alpha);
    const y = floorY(view.level);
    me.setWorking(tasks.working() || fixGame !== null || holdingValve !== null);
    me.place(view.x, y, view.z, view.heading, frameDt);
    // The shadow camera follows me, so shadows stay sharp near the player.
    sun.position.set(view.x + 20, y + 40, view.z + 10);
    sun.target.position.set(view.x, y, view.z);
    tasks.update(view, nowMs);
    const others = driver.others(nowMs);
    const bodiesNow = driver.bodies();
    const ctx = { me: view, ghost, saboteur, others, bodies: bodiesNow, bellUsed, meeting };
    const bodyToReport = reportTarget(ctx);
    const fixAt = fixStationAt(ctx, sabotage, layout);
    if (holdingValve && fixAt !== holdingValve) holdingValve = null; // walked away: the server lets go too
    if (fixGame && fixAt !== "breakers") closeFixGame();
    if (bodyToReport) tasks.setOverride({ label: "Report", run: () => link.report(bodyToReport.slot) });
    else if (fixAt === "breakers") {
      tasks.setOverride({
        label: "Reset breakers",
        run: () => {
          if (fixGame) return;
          fixGame = mountMiniGame(panelRoot, "breakers", {
            solved: () => {
              link.fix("breakers");
              closeFixGame();
            },
            cancel: closeFixGame,
          });
        },
      });
    } else if (fixAt) {
      const valve = fixAt;
      tasks.setOverride(
        holdingValve === valve
          ? {
              label: "Let go",
              run: () => {
                holdingValve = null;
                link.valve(valve, false);
              },
            }
          : {
              label: "Hold valve",
              run: () => {
                holdingValve = valve;
                link.valve(valve, true);
              },
            },
      );
    } else if (bellAvailable(ctx, layout)) {
      tasks.setOverride({
        label: "Ring bell",
        run: () => {
          bellUsed = true;
          link.bell();
        },
      });
    } else tasks.setOverride(null);
    if (saboteur) {
      const t = killTarget(ctx);
      killSlot = t ? t.slot : null;
      const wait = Math.ceil((killReadyAt - nowMs) / 1000);
      killButton.disabled = killSlot === null || wait > 0 || ghost;
      killButton.textContent = wait > 0 ? `Eliminate ${wait}` : "Eliminate";
      const sabWait = Math.ceil((sabotageReadyAt - nowMs) / 1000);
      sabButton.disabled = ghost || meeting || sabWait > 0;
      sabButton.textContent = sabWait > 0 ? `Sabotage ${sabWait}` : "Sabotage";
      if (sabButton.disabled) sabMenu.hidden = true;
      for (const b of sabMenu.querySelectorAll("button")) {
        b.disabled = b.dataset.kind === "S03" ? sabotage.powerCut : sabotage.boiler !== null;
      }
    }
    if (sabotage.boiler) {
      const s = Math.max(0, Math.ceil((boilerEndsAt - nowMs) / 1000));
      alert.textContent = `Boiler pressure critical! ${s} s · hold both valves (${sabotage.boiler.held.length}/2)`;
    }
    // Dev builds only: expose the position for end-to-end tests.
    if (import.meta.env.DEV) container.dataset.pos = `${view.x.toFixed(2)},${view.z.toFixed(2)},${view.level}`;
    effects.setMarkers([...tasks.doableStations(), ...(ghost ? [] : fixStations(sabotage))]);
    effects.update(Math.min(dt, 0.1), nowMs);
    ship.update(nowMs);

    // Other players. Only the same level is drawn (the deck plate hides the other anyway).
    const seen = new Set<number>();
    for (const o of others) {
      seen.add(o.slot);
      const r = remoteFor(o.slot, o.name);
      r.character.setGhost(o.ghost);
      r.character.object.visible = o.level === view.level;
      r.character.place(o.x, floorY(o.level), o.z, o.heading, frameDt);
    }
    for (const slot of [...remotes.keys()]) if (!seen.has(slot)) removeRemote(slot);

    // Bodies lie where the player fell (R4), drawn on their level only.
    const seenBodies = new Set<number>();
    for (const b of bodiesNow) {
      seenBodies.add(b.slot);
      let mesh = bodies.get(b.slot);
      if (!mesh) {
        mesh = createCharacter(SLOT_COLORS[b.slot % SLOT_COLORS.length]!);
        // Fall the way the player was facing, if we saw them.
        const was = remotes.get(b.slot)?.character.object;
        mesh.place(b.x, floorY(b.level), b.z, was ? -was.rotation.y : 0, 0);
        mesh.fall(firstFrame);
        scene.add(mesh.object);
        bodies.set(b.slot, mesh);
      }
      mesh.object.visible = b.level === view.level;
      mesh.place(b.x, floorY(b.level), b.z, -mesh.object.rotation.y, frameDt);
    }
    for (const [slot, mesh] of [...bodies]) {
      if (!seenBodies.has(slot)) {
        scene.remove(mesh.object);
        mesh.dispose();
        bodies.delete(slot);
      }
    }

    // Third-person camera with a raycast so it never goes through walls or ceilings.
    head.set(view.x, y + CameraConfig.headHeight, view.z);
    const b = backDirection(cam);
    back.set(b.x, b.y, b.z);
    raycaster.set(head, back);
    raycaster.far = CameraConfig.distance + CameraConfig.wallPadding;
    const hit = raycaster.intersectObjects(ship.collidables, false)[0];
    camera.position.copy(head).addScaledVector(back, clampDistance(hit ? hit.distance : null));
    camera.lookAt(head);

    const space = spaceAt(layout, view.level, view.x, view.z);
    // Power cut (R6, extended): the interior and the deck go dark; saboteurs see further.
    // Fades over ~0.5 s; the server's visibility filter switches at once.
    const onDeck = space === "deck";
    const cut = sabotage.powerCut && space !== null && !ghost;
    darkness += ((cut ? 1 : 0) - darkness) * Math.min(1, frameDt * 4);
    if (darkness < 0.001) darkness = 0;
    const range = onDeck
      ? saboteur
        ? GameConfig.powerCutDeckRangeSaboteur
        : GameConfig.powerCutDeckRangeSailor
      : saboteur
        ? GameConfig.powerCutRangeSaboteur
        : GameConfig.powerCutRangeSailor;
    if (fog instanceof THREE.Fog) {
      fog.near = THREE.MathUtils.lerp(40, 0.5, darkness);
      fog.far = THREE.MathUtils.lerp(160, range + 1.5, darkness);
      fog.color.copy(DAY_SKY).lerp(onDeck ? NIGHT_DECK : NIGHT_INSIDE, darkness);
      sky.copy(fog.color);
    }
    sun.intensity = THREE.MathUtils.lerp(1.6, onDeck ? 0.3 : 0.1, darkness);
    sun.color.copy(SUN_DAY).lerp(MOON, darkness);
    ship.setLamps(!sabotage.powerCut);
    scene.environmentIntensity = THREE.MathUtils.lerp(1, 0.15, darkness);
    hemi.intensity = THREE.MathUtils.lerp(1.2, onDeck ? 0.3 : 0.35, darkness);
    lantern.intensity = 2 * darkness;
    // Held up ahead of the player: lights the way forward without blowing out the body.
    lantern.position.set(head.x - back.x * 1.2, head.y + 0.6, head.z - back.z * 1.2);
    shipMap.update({ me: view, space, doable: tasks.doableStations(), sabotage });
    if (space && space !== lastSpace) {
      lastSpace = space;
      spaceLabel.textContent = SPACE_NAMES[space];
    }
    fpsFrames++;
    if (showStats && nowMs - fpsSince >= 1000) {
      const tris = Math.round(renderer.info.render.triangles / 1000);
      fpsLabel.textContent = `${fpsFrames} FPS · ${renderer.info.render.calls} draws · ${tris}k tris`;
      netLabel.textContent = driver.debug();
      fpsFrames = 0;
      fpsSince = nowMs;
    }
    firstFrame = false;
    renderer.render(scene, camera);
  });

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    renderer.setAnimationLoop(null);
    window.removeEventListener("resize", resize);
    driver.dispose();
    keyboard.dispose();
    joystick.dispose();
    drag.dispose();
    for (const slot of [...remotes.keys()]) removeRemote(slot);
    for (const mesh of bodies.values()) mesh.dispose();
    bodies.clear();
    tasks.dispose();
    closeFixGame();
    effects.dispose();
    ship.dispose();
    me.dispose();
    envMap.dispose();
    renderer.dispose();
    container.remove();
    rotateHint.remove();
  };
  const leave = () => {
    if (disposed) return;
    dispose();
    onExit();
  };
  exit.addEventListener("click", leave);
  return {
    setBanner(text) {
      banner.hidden = text === null;
      banner.textContent = text ?? "";
    },
    setTaskState: (s) => tasks.setState(s),
    setVoyage(percent) {
      voyageFill.style.width = `${percent}%`;
      voyageText.textContent = `Voyage ${percent}%`;
    },
    playEffect: (s) => effects.play(s),
    setRole(role) {
      saboteur = role === "saboteur";
      if (saboteur && !killButton.isConnected) hud.append(killButton, sabButton, sabMenu);
      if (!saboteur) {
        killButton.remove();
        sabButton.remove();
        sabMenu.remove();
      }
    },
    setGhost() {
      ghost = true;
      me.setGhost(true);
      killButton.remove();
      sabButton.remove();
      sabMenu.remove();
      closeFixGame();
      tasks.closePanel();
    },
    setMeeting(active) {
      if (active) {
        shipMap.close();
        tasks.closePanel();
        closeFixGame();
        holdingValve = null;
      }
      if (meeting && !active) {
        killReadyAt = performance.now() + GameConfig.killGraceMs;
        sabotageReadyAt = performance.now() + GameConfig.sabotageGraceMs;
      }
      meeting = active;
    },
    setSabotage(next) {
      // A new sabotage restarts the saboteur team's shared cooldown (R7).
      if ((next.powerCut && !sabotage.powerCut) || (next.boiler && !sabotage.boiler)) {
        sabotageReadyAt = performance.now() + GameConfig.sabotageCooldownMs;
      }
      if (next.boiler) boilerEndsAt = performance.now() + next.boiler.endsInMs;
      if (!next.boiler) holdingValve = null;
      sabotage = next;
      alert.hidden = !next.boiler && !next.powerCut;
      alert.dataset.critical = next.boiler ? "1" : "";
      if (!next.boiler && next.powerCut) alert.textContent = "Power cut! Reset the breakers in the cargo hold.";
    },
    exit: leave,
    dispose,
  };
}
