import * as THREE from "three";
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
import { encodeLook, type TaskState } from "../shared/protocol";
import { createTaskController, type TaskLink } from "../tasks/taskController";
import { el } from "../ui/dom";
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
  /** Same as tapping Leave: dispose and call onExit. */
  exit(): void;
  dispose(): void;
}

/** Sandbox: no server, so finished visual tasks play their effect locally. */
function sandboxLink(play: (station: string) => void): TaskLink {
  return {
    start() {},
    cancel() {},
    complete(station) {
      if (station === "furnace" || station === "bow-turret") play(station);
    },
  };
}

/**
 * The in-match screen: renderer, ship, characters, third-person camera, touch and
 * keyboard input, HUD. Positions come from the driver (local sandbox or network).
 */
export function startGame(root: HTMLElement, driver: GameDriver, onExit: () => void, link?: TaskLink): GameHandle {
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
  const container = el("div", { className: "game" }, canvas, left, right, hud, panelRoot);
  root.append(container);
  const effects = createShipEffects(layout);
  const tasks = createTaskController(panelRoot, link ?? sandboxLink((s) => effects.play(s)), layout);
  hud.append(
    el("div", { className: "hud-top-left" }, spaceLabel, tasks.list, fpsLabel, netLabel),
    voyage,
    exit,
    banner,
    tasks.action,
  );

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

  let cam: OrbitCamera = { yaw: 0, pitch: (20 * Math.PI) / 180 };
  const keyboard = createKeyboard();
  const joystick = createJoystick(left);
  const drag = createCameraDrag(right);

  const loop = new FixedLoop(1 / GameConfig.tickHz, () => {
    const stick = strongerStick(joystick.stick, keyboardStick(keyboard.pressed));
    const move = cameraRelativeMove(stick, cam.yaw);
    driver.tick(quantizeAxis(move.x), quantizeAxis(move.z), encodeLook(cam.yaw), tasks.speedScale());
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
    const alpha = loop.advance(dt);
    lastMs = nowMs;
    const { dx, dy } = drag.take();
    cam = applyDrag(cam, dx, dy);

    const view = driver.me(alpha);
    const y = floorY(view.level);
    me.object.position.set(view.x, y, view.z);
    me.object.rotation.y = -view.heading;
    tasks.update(view, nowMs);
    // Dev builds only: expose the position for end-to-end tests.
    if (import.meta.env.DEV) container.dataset.pos = `${view.x.toFixed(2)},${view.z.toFixed(2)},${view.level}`;
    effects.setMarkers(tasks.doableStations());
    effects.update(Math.min(dt, 0.1), nowMs);

    // Other players. Only the same level is drawn (the deck plate hides the other anyway).
    const seen = new Set<number>();
    for (const o of driver.others(nowMs)) {
      seen.add(o.slot);
      const r = remoteFor(o.slot, o.name);
      r.character.object.visible = o.level === view.level;
      r.character.object.position.set(o.x, floorY(o.level), o.z);
      r.character.object.rotation.y = -o.heading;
    }
    for (const slot of [...remotes.keys()]) if (!seen.has(slot)) removeRemote(slot);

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
    if (space && space !== lastSpace) {
      lastSpace = space;
      spaceLabel.textContent = SPACE_NAMES[space];
    }
    fpsFrames++;
    if (nowMs - fpsSince >= 1000) {
      fpsLabel.textContent = `${fpsFrames} FPS · ${renderer.info.render.calls} draws`;
      netLabel.textContent = driver.debug();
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
    driver.dispose();
    keyboard.dispose();
    joystick.dispose();
    drag.dispose();
    for (const slot of [...remotes.keys()]) removeRemote(slot);
    tasks.dispose();
    effects.dispose();
    ship.dispose();
    me.dispose();
    renderer.dispose();
    container.remove();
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
    exit: leave,
    dispose,
  };
}
