import type { LobbyState } from "../shared/protocol";

export interface RoomPlayerView {
  name: string;
  isHost: boolean;
  isMe: boolean;
}

export interface RoomView {
  code: string;
  isHost: boolean;
  canStart: boolean;
  /** Short line under the Start button / for guests. */
  hint: string;
  countLabel: string;
  players: RoomPlayerView[];
}

/** Pure view model for the room screen. */
export function roomViewModel(state: LobbyState, myUserId: string): RoomView {
  const isHost = state.hostId === myUserId;
  const count = state.players.length;
  const missing = state.minPlayers - count;
  const enough = missing <= 0;
  let hint: string;
  if (state.phase !== "lobby") hint = "The voyage is starting…";
  else if (!enough) hint = `Waiting for ${missing} more player${missing === 1 ? "" : "s"}`;
  else if (isHost) hint = "Everyone aboard? Start when ready.";
  else hint = "Waiting for the host to start";
  return {
    code: state.code,
    isHost,
    canStart: isHost && enough && state.phase === "lobby",
    hint,
    countLabel: `${count} / ${state.maxPlayers} players (need ${state.minPlayers})`,
    players: state.players.map((p) => ({ name: p.name, isHost: p.id === state.hostId, isMe: p.id === myUserId })),
  };
}
