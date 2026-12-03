import "./style.css";
import { loadNetConfig } from "./net/config";
import { connect } from "./net/connection";
import { getOrCreateDeviceId } from "./net/deviceId";
import { devDeviceId } from "./net/devPlayer";
import { createRoom, joinRoom, type Room } from "./net/room";
import type { Connection } from "./net/connection";
import { createScene } from "./render/scene";
import { tryCreate } from "./render/tryCreate";
import { startLocalGame } from "./game/localGame";
import { mountEnterScreen } from "./ui/enterScreen";
import { mountLobbyMenu } from "./ui/lobbyMenu";
import { loadName, saveName } from "./ui/nameStore";
import { mountRoomScreen } from "./ui/roomScreen";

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
function enterGame(root: HTMLElement, spawnIndex: number, onExit: () => void): void {
  menuScene?.dispose();
  menuScene = null;
  canvas.hidden = true;
  startLocalGame(root, {
    spawnIndex,
    onExit: () => {
      canvas.hidden = false;
      menuScene = tryCreate(() => createScene(canvas));
      onExit();
    },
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
      const me = room.lastState?.players.findIndex((p) => p.id === room.myUserId) ?? 0;
      enterGame(root, Math.max(me, 0), leaveRoom);
    },
  });
}

const sandbox = import.meta.env.DEV && new URLSearchParams(window.location.search).has("sandbox");
if (sandbox && webglOk) {
  // Dev only: walk the ship without a server (movement testing on phones).
  enterGame(app, 0, () => window.location.reload());
} else {
  mountEnterScreen(app, () => connect(cfg, deviceId), {
    fatal: webglOk ? undefined : "This device or browser cannot run 3D (WebGL). Try Chrome or Safari.",
    onConnected: (conn) => showLobbyMenu(app, conn),
  });
}
