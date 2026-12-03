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
import { startGame, type GameHandle, type GameLink } from "./game/gameView";
import { createLocalDriver } from "./game/localDriver";
import { createNetDriver } from "./game/netDriver";
import { mountEnterScreen } from "./ui/enterScreen";
import { mountLobbyMenu } from "./ui/lobbyMenu";
import { loadName, saveName } from "./ui/nameStore";
import { showGameOver } from "./ui/gameOver";
import { mountMeeting, type MeetingOverlay } from "./ui/meetingView";
import { showRoleReveal } from "./ui/roleReveal";
import { mountRoomScreen } from "./ui/roomScreen";
import type { GameRole, MeetingState } from "./shared/protocol";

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
function enterGame(root: HTMLElement, driver: GameDriver, onExit: () => void, link?: GameLink): GameHandle {
  menuScene?.dispose();
  menuScene = null;
  canvas.hidden = true;
  return startGame(
    root,
    driver,
    () => {
      canvas.hidden = false;
      menuScene = tryCreate(() => createScene(canvas));
      onExit();
    },
    link,
  );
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
      let hideResults = () => {};
      // Game over → the room is back in the lobby phase; "Back to room" shows the room screen.
      let afterGame: (() => void) | null = null;
      let meeting: MeetingOverlay | null = null;
      const closeMeeting = () => {
        meeting?.dispose();
        meeting = null;
      };
      const link: GameLink = {
        start: (s) => room.sendTaskStart(s),
        cancel: () => room.sendTaskCancel(),
        complete: (s) => room.sendTaskComplete(s),
        kill: (slot) => room.sendKill(slot),
        report: (slot) => room.sendReport(slot),
        bell: () => room.sendBell(),
        sabotage: (kind) => room.sendSabotage(kind),
        fix: (station) => room.sendFix(station),
        valve: (station, hold) => room.sendValve(station, hold),
      };
      const game = enterGame(
        root,
        createNetDriver(room),
        () => {
          hideReveal();
          hideResults();
          closeMeeting();
          if (afterGame) afterGame();
          else leaveRoom();
        },
        link,
      );
      const reveal = (role: GameRole) => {
        const names = role.teammates.map((id) => room.slots.find((p) => p.id === id)?.name ?? "?");
        hideReveal = showRoleReveal(root, role, names);
        game.setRole(role.role);
      };
      const killed = () => {
        game.setGhost();
        game.setBanner("You were eliminated. As a ghost you can still do tasks.");
        window.setTimeout(() => game.setBanner(null), 5000);
      };
      const onMeeting = (ms: MeetingState) => {
        if (ms.phase === "ended") {
          closeMeeting();
          game.setMeeting(false);
          return;
        }
        game.setMeeting(true);
        if (!meeting) meeting = mountMeeting(root, room.slots, room.mySlot, (slot) => room.sendVote(slot));
        meeting.update(ms);
      };
      room.events = {
        ...room.events,
        onRole: reveal,
        onTaskState: (s) => game.setTaskState(s),
        onVoyage: (p) => game.setVoyage(p),
        onTaskEffect: (s) => game.playEffect(s),
        onKilled: killed,
        onMeeting,
        onSabotage: (st) => game.setSabotage(st),
        onGameOver: (over) => {
          hideReveal();
          closeMeeting();
          afterGame = () => showRoom(root, conn, room);
          hideResults = showGameOver(root, over, room.myUserId, () => {
            hideResults();
            game.exit();
          });
        },
        onDisconnect: () => game.setBanner("Disconnected from the game server. Tap Leave, then reload."),
      };
      if (room.role) reveal(room.role);
      if (room.taskState) game.setTaskState(room.taskState);
      if (room.ghost) killed();
      if (room.meeting) onMeeting(room.meeting);
      game.setSabotage(room.sabotage);
      game.setVoyage(room.voyage);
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
