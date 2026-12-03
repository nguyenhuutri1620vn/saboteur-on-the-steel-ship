import * as THREE from "three";
import { FixedLoop } from "../core/fixedLoop";
import { createCameraDrag } from "../input/cameraDrag";
import { createJoystick } from "../input/joystick";
import { createKeyboard } from "../input/keyboard";
import { cameraRelativeMove, keyboardStick, strongerStick } from "../input/stick";
import { SHIP_LAYOUT, findLevel, spaceAt, type SpaceId } from "../physics/layout";
import { stepMovement, type MoveState } from "../physics/movement";
import { createCharacter } from "../render/character";
import { CameraConfig, applyDrag, backDirection, clampDistance, type OrbitCamera } from "../render/followCamera";
import { createShipView } from "../render/shipView";
import { GameConfig } from "../shared/gameConfig";
import { el } from "../ui/dom";

export const SPACE_NAMES: Record<SpaceId, string> = {
  deck: "Open deck",
  bridge: "Bridge & engine room",
  hold: "Cargo hold",
};

export interface LocalGameOptions {
  spawnIndex: number;
  onExit(): void;
}

/** Shortest-path angle blend. */
function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

/**
 * M2: one player walking the blockout ship locally. Movement runs at the server tick
 * rate through the shared stepMovement; M3 sends the same inputs to the server.
 */
export function startLocalGame(root: HTMLElement, opts: LocalGameOptions): { dispose(): void } {
  const layout = SHIP_LAYOUT;
  const canvas = el("canvas", { className: "game-canvas" });
  const left = el("div", { className: "touch-zone left" });
  const right = el("div", { className: "touch-zone right" });
  const spaceLabel = el("div", { className: "hud-space" });
  const fpsLabel = el("div", { className: "hud-fps" });
  const exit = el("button", { type: "button", className: "hud-exit", textContent: "Leave" });
  const hud = el("div", { className: "hud" }, el("div", { className: "hud-top-left" }, spaceLabel, fpsLabel), exit);
  const container = el("div", { className: "game" }, canvas, left, right, hud);
  root.append(container);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87a7b3);
  scene.fog = new THREE.Fog(0x87a7b3, 40, 160);
  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 400);
  const sun = new THREE.DirectionalLight(0xffe2b8, 1.6);
  sun.position.set(20, 40, 10);
  scene.add(sun, new THREE.HemisphereLight(0xcfe6f0, 0x3a2e24, 1.2));

  const ship = createShipView(layout);
  scene.add(ship.group);
  const me = createCharacter(0x3a8c8c);
  scene.add(me.object);

  const spawn = layout.spawns[opts.spawnIndex % layout.spawns.length] ?? [0, 0];
  let prev: MoveState = { x: spawn[0], z: spawn[1], level: "deck", heading: 0 };
  let curr = prev;
  let cam: OrbitCamera = { yaw: 0, pitch: (20 * Math.PI) / 180 };

  const keyboard = createKeyboard();
  const joystick = createJoystick(left);
  const drag = createCameraDrag(right);

  const loop = new FixedLoop(1 / GameConfig.tickHz, () => {
    const stick = strongerStick(joystick.stick, keyboardStick(keyboard.pressed));
    prev = curr;
    curr = stepMovement(curr, cameraRelativeMove(stick, cam.yaw), 1 / GameConfig.tickHz, layout);
  });

  const raycaster = new THREE.Raycaster();
  const head = new THREE.Vector3();
  const back = new THREE.Vector3();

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
    const alpha = loop.advance((nowMs - lastMs) / 1000);
    lastMs = nowMs;
    const { dx, dy } = drag.take();
    cam = applyDrag(cam, dx, dy);

    // Blend between the last two ticks; snap when the level changed (ladder/hatch).
    const same = prev.level === curr.level;
    const x = same ? prev.x + (curr.x - prev.x) * alpha : curr.x;
    const z = same ? prev.z + (curr.z - prev.z) * alpha : curr.z;
    const y = findLevel(layout, curr.level)?.floorY ?? 0;
    me.object.position.set(x, y, z);
    me.object.rotation.y = -lerpAngle(prev.heading, curr.heading, alpha);

    // Third-person camera with a raycast so it never goes through walls or ceilings.
    head.set(x, y + CameraConfig.headHeight, z);
    const b = backDirection(cam);
    back.set(b.x, b.y, b.z);
    raycaster.set(head, back);
    raycaster.far = CameraConfig.distance + CameraConfig.wallPadding;
    const hit = raycaster.intersectObjects(ship.collidables, false)[0];
    const dist = clampDistance(hit ? hit.distance : null);
    camera.position.copy(head).addScaledVector(back, dist);
    camera.lookAt(head);

    const space = spaceAt(layout, curr.level, curr.x, curr.z);
    if (space && space !== lastSpace) {
      lastSpace = space;
      spaceLabel.textContent = SPACE_NAMES[space];
    }
    fpsFrames++;
    if (nowMs - fpsSince >= 1000) {
      fpsLabel.textContent = `${fpsFrames} FPS · ${renderer.info.render.calls} draws`;
      fpsFrames = 0;
      fpsSince = nowMs;
    }
    renderer.render(scene, camera);
  });

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    renderer.setAnimationLoop(null);
    window.removeEventListener("resize", resize);
    keyboard.dispose();
    joystick.dispose();
    drag.dispose();
    ship.dispose();
    me.dispose();
    renderer.dispose();
    container.remove();
  };
  exit.addEventListener("click", () => {
    dispose();
    opts.onExit();
  });
  return { dispose };
}
