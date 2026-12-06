import { Client, type MatchData, type Session } from "@heroiclabs/nakama-js";
import type { NetConfig } from "./config";

/** The realtime socket subset the client uses; lets tests inject a fake. */
export interface SocketLike {
  connect(session: Session, createStatus?: boolean): Promise<Session>;
  disconnect(fireDisconnectEvent: boolean): void;
  joinMatch(matchId: string, token?: string, metadata?: Record<string, string>): Promise<unknown>;
  leaveMatch(matchId: string): Promise<void>;
  sendMatchState(matchId: string, opCode: number, data: string | Uint8Array): Promise<void>;
  onmatchdata: (data: MatchData) => void;
  ondisconnect: (evt: Event) => void;
}

/** The subset of the nakama-js Client this module uses; lets tests inject a fake. */
export interface ClientLike {
  authenticateDevice(id: string, create?: boolean): Promise<Session>;
  createSocket(useSSL?: boolean): SocketLike;
  rpc(session: Session, id: string, input: object): Promise<{ payload?: object }>;
}

/** A live connection; the caller owns the socket and must keep it for realtime traffic. */
export interface Connection {
  client: ClientLike;
  session: Session;
  socket: SocketLike;
  /** Needed to open a replacement socket when reconnecting (R10). */
  useSSL: boolean;
}

export type ConnectResult =
  | { ok: true; serverVersion: string; connection: Connection }
  | { ok: false; message: string };

function defaultClient(cfg: NetConfig): ClientLike {
  return new Client(cfg.serverKey, cfg.host, cfg.port, cfg.useSSL);
}

/**
 * Authenticates anonymously, opens the realtime socket and checks the server's healthcheck RPC.
 * On any failure the socket (if opened) is closed, so Retry never leaks connections.
 */
export async function connect(
  cfg: NetConfig,
  deviceId: string,
  deps: { createClient?: (cfg: NetConfig) => ClientLike } = {},
): Promise<ConnectResult> {
  const failure: ConnectResult = {
    ok: false,
    message: `Cannot reach the game server (${cfg.host}:${cfg.port})`,
  };
  let socket: SocketLike | undefined;
  try {
    const client = (deps.createClient ?? defaultClient)(cfg);
    const session = await client.authenticateDevice(deviceId, true);
    socket = client.createSocket(cfg.useSSL);
    await socket.connect(session, true);
    const res = await client.rpc(session, "healthcheck", {});
    const payload = res.payload as { ok?: unknown; version?: unknown } | undefined;
    if (payload?.ok !== true || typeof payload.version !== "string") {
      socket.disconnect(false);
      return failure;
    }
    return { ok: true, serverVersion: payload.version, connection: { client, session, socket, useSSL: cfg.useSSL } };
  } catch (err) {
    console.warn("connect failed", err);
    socket?.disconnect(false);
    return failure;
  }
}
