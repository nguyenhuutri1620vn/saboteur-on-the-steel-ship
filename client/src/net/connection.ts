import { Client, type Session } from "@heroiclabs/nakama-js";
import type { NetConfig } from "./config";

/** The subset of the nakama-js Client this module uses; lets tests inject a fake. */
export interface ClientLike {
  authenticateDevice(id: string, create?: boolean): Promise<Session>;
  createSocket(useSSL?: boolean): { connect(session: Session, createStatus?: boolean): Promise<Session> };
  rpc(session: Session, id: string, input: object): Promise<{ payload?: object }>;
}

export type ConnectResult = { ok: true; serverVersion: string } | { ok: false; message: string };

function defaultClient(cfg: NetConfig): ClientLike {
  return new Client(cfg.serverKey, cfg.host, cfg.port, cfg.useSSL);
}

/** Authenticates anonymously, opens the realtime socket and checks the server's healthcheck RPC. */
export async function connect(
  cfg: NetConfig,
  deviceId: string,
  deps: { createClient?: (cfg: NetConfig) => ClientLike } = {},
): Promise<ConnectResult> {
  const failure: ConnectResult = {
    ok: false,
    message: `Cannot reach the game server (${cfg.host}:${cfg.port})`,
  };
  try {
    const client = (deps.createClient ?? defaultClient)(cfg);
    const session = await client.authenticateDevice(deviceId, true);
    await client.createSocket(cfg.useSSL).connect(session, true);
    const res = await client.rpc(session, "healthcheck", {});
    const payload = res.payload as { ok?: unknown; version?: unknown } | undefined;
    if (payload?.ok !== true || typeof payload.version !== "string") return failure;
    return { ok: true, serverVersion: payload.version };
  } catch (err) {
    console.warn("connect failed", err);
    return failure;
  }
}
