import "./style.css";
import { loadNetConfig } from "./net/config";
import { connect } from "./net/connection";
import { getOrCreateDeviceId } from "./net/deviceId";
import { devDeviceId } from "./net/devPlayer";
import { createRoom, joinRoom, type Room } from "./net/room";
import type { Connection } from "./net/connection";
import { createScene } from "./render/scene";
import { tryCreate } from "./render/tryCreate";
import type { GameDriver } from "./game/driver";
import { startGame, type GameHandle } from "./game/gameView";
import { createLocalDriver } from "./game/localDriver";
import { createNetDriver } from "./game/netDriver";
import { mountEnterScreen } from "./ui/enterScreen";
import { mountLobbyMenu } from "./ui/lobbyMenu";
import { loadName, saveName } from "./ui/nameStore";
import { showRoleReveal } from "./ui/roleReveal";
import { mountRoomScreen } from "./ui/roomScreen";
import type { GameRole } from "./shared/protocol";

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function makeId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("#app not found");

const canvas = document.createElement("canvas");
app.append(canvas);
let menuScene = tryCreate(() => createScene(canvas));
const webglOk = menuScene !== null;

/** Swaps the title-screen scene for the game; returns to the menu scene on exit. */
function enterGame(root: HTMLElement, driver: GameDriver, onExit: () => void): GameHandle {
  menuScene?.dispose();
  menuScene = null;
  canvas.hidden = true;
  return startGame(root, driver, () => {
    canvas.hidden = false;
    menuScene = tryCreate(() => createScene(canvas));
    onExit();
  });
}

const cfg = loadNetConfig(import.meta.env, window.location.hostname);
const deviceId = devDeviceId(
  getOrCreateDeviceId(safeLocalStorage(), makeId),
  window.location.search,
  import.meta.env.DEV,
);

function showLobbyMenu(root: HTMLElement, conn: Connection): void {
  const enterRoom = (result: { ok: true; room: Room } | { ok: false; message: string }): string | null => {
    if (!result.ok) return result.message;
    unmount();
    showRoom(root, conn, result.room);
    return null;
  };
  const unmount = mountLobbyMenu(root, loadName(safeLocalStorage()), {
    create: async (name) => {
      saveName(safeLocalStorage(), name);
      return enterRoom(await createRoom(conn, name));
    },
    join: async (code, name) => {
      saveName(safeLocalStorage(), name);
      return enterRoom(await joinRoom(conn, code, name));
    },
  });
}

/** Dev only (R11): `?saboteur=me` on the host's URL forces the host to be the saboteur. */
function devForcedSaboteur(room: Room): string | undefined {
  const me = import.meta.env.DEV && new URLSearchParams(window.location.search).get("saboteur") === "me";
  return me ? room.myUserId : undefined;
}

function showRoom(root: HTMLElement, conn: Connection, room: Room): void {
  const leaveRoom = () => {
    void room.leave();
    showLobbyMenu(root, conn);
  };
  const unmount = mountRoomScreen(root, room, {
    leave: () => {
      unmount();
      leaveRoom();
    },
    reload: () => window.location.reload(),
    started: () => {
      unmount();
      let hideReveal = () => {};
      const game = enterGame(root, createNetDriver(room), () => {
        hideReveal();
        leaveRoom();
      });
      const reveal = (role: GameRole) => {
        const names = role.teammates.map((id) => room.slots.find((p) => p.id === id)?.name ?? "?");
        hideReveal = showRoleReveal(root, role, names);
      };
      room.events = {
        ...room.events,
        onRole: reveal,
        onDisconnect: () => game.setBanner("Disconnected from the game server. Tap Leave, then reload."),
      };
      if (room.role) reveal(room.role);
    },
  }, devForcedSaboteur(room));
}

const sandbox = import.meta.env.DEV && new URLSearchParams(window.location.search).has("sandbox");
if (sandbox && webglOk) {
  // Dev only: walk the ship without a server (movement testing on phones).
  enterGame(app, createLocalDriver(0), () => window.location.reload());
} else {
  mountEnterScreen(app, () => connect(cfg, deviceId), {
    fatal: webglOk ? undefined : "This device or browser cannot run 3D (WebGL). Try Chrome or Safari.",
    onConnected: (conn) => showLobbyMenu(app, conn),
  });
}
