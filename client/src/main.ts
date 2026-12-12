import "./style.css";
import { loadNetConfig } from "./net/config";
import { connect } from "./net/connection";
import { getOrCreateDeviceId } from "./net/deviceId";
import { devDeviceId } from "./net/devPlayer";
import { createRoom, joinById, joinRoom, type Room } from "./net/room";
import { clearResume, loadResume, saveResume } from "./net/resumeStore";
import type { Connection } from "./net/connection";
import { keepScreenOn, lockLandscape, vibrate } from "./core/device";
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

function safeSessionStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function makeId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

// iOS Safari ignores user-scalable=no; its proprietary gesture events still let a page
// block pinch zoom (a two-finger joystick + camera drag would otherwise zoom the page).
document.addEventListener("gesturestart", (e) => e.preventDefault());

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

const cfg = loadNetConfig(import.meta.env, window.location);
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

/** After a reload, rejoin the room this tab was in (R10); otherwise show the menu. */
async function resumeOrMenu(root: HTMLElement, conn: Connection): Promise<void> {
  const saved = loadResume(safeSessionStorage());
  if (saved) {
    const res = await joinById(conn, saved.matchId, saved.name);
    if (res.ok) return showRoom(root, conn, res.room);
    clearResume(safeSessionStorage());
  }
  showLobbyMenu(root, conn);
}

function showRoom(root: HTMLElement, conn: Connection, room: Room): void {
  saveResume(safeSessionStorage(), { matchId: room.matchId, name: room.myName });
  const leaveRoom = () => {
    clearResume(safeSessionStorage());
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
      // Phone life support for the match: screen stays on, and a socket that iOS killed
      // in the background is noticed (watchdog) instead of leaving the game frozen.
      const releaseScreen = keepScreenOn(navigator, document);
      const checkAlive = () => {
        if (document.visibilityState === "visible") room.checkAlive();
      };
      const watchdog = window.setInterval(checkAlive, 1000);
      document.addEventListener("visibilitychange", checkAlive);
      const game = enterGame(
        root,
        createNetDriver(room),
        () => {
          releaseScreen();
          window.clearInterval(watchdog);
          document.removeEventListener("visibilitychange", checkAlive);
          hideReveal();
          hideResults();
          closeMeeting();
          if (afterGame) afterGame();
          else leaveRoom();
        },
        link,
      );
      let revealed = false;
      const reveal = (role: GameRole) => {
        game.setRole(role.role);
        if (revealed) return; // a rejoin resends GAME_ROLE: do not pop the card again
        revealed = true;
        const names = role.teammates.map((id) => room.slots.find((p) => p.id === id)?.name ?? "?");
        hideReveal = showRoleReveal(root, role, names);
      };
      const killed = () => {
        vibrate(navigator, [120, 60, 120]);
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
        if (!meeting) vibrate(navigator, 200);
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
        onReconnecting: () => game.setBanner("Connection lost. Reconnecting…"),
        onResumed: (inGame) => {
          game.setBanner(null);
          if (inGame) return;
          // The match ended while I was away: back to the room (now in the lobby phase).
          afterGame = () => showRoom(root, conn, room);
          game.exit();
        },
        onDisconnect: () => game.setBanner("Lost the connection to the game. Tap Leave to return to the menu."),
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
  const isPhone = window.matchMedia("(pointer: coarse)").matches;
  mountEnterScreen(
    app,
    () => {
      // Inside the tap: fullscreen + landscape lock where supported (Chrome Android).
      if (isPhone) void lockLandscape(document.documentElement, window.screen);
      return connect(cfg, deviceId);
    },
    {
    fatal: webglOk ? undefined : "This device or browser cannot run 3D (WebGL). Try Chrome or Safari.",
    onConnected: (conn) => void resumeOrMenu(app, conn),
    },
  );
}
