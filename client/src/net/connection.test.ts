import { describe, expect, it } from "vitest";
import { connect, type ClientLike } from "./connection";
import type { NetConfig } from "./config";

const cfg: NetConfig = { host: "localhost", port: "7350", useSSL: false, serverKey: "defaultkey" };

let disconnects = 0;
const socket = {
  connect: async () => ({}) as never,
  disconnect: () => {
    disconnects++;
  },
  joinMatch: async () => ({}),
  leaveMatch: async () => {},
  sendMatchState: async () => {},
  onmatchdata: () => {},
  ondisconnect: () => {},
};

function fakeClient(overrides: Partial<ClientLike> = {}): ClientLike {
  disconnects = 0;
  return {
    authenticateDevice: async () => ({}) as never,
    createSocket: () => socket,
    rpc: async () => ({ payload: { ok: true, version: "0.1.0" } }),
    ...overrides,
  };
}

describe("connect", () => {
  it("returns serverVersion and keeps the open socket on success", async () => {
    const res = await connect(cfg, "dev", { createClient: () => fakeClient() });
    expect(res).toMatchObject({ ok: true, serverVersion: "0.1.0" });
    expect(res.ok && res.connection.socket).toBe(socket);
    expect(disconnects).toBe(0);
  });

  it("closes the socket when the RPC fails after connecting (no leak on Retry)", async () => {
    const failingRpc = fakeClient({
      rpc: async () => {
        throw new Error("rpc not found");
      },
    });
    const res = await connect(cfg, "dev", { createClient: () => failingRpc });
    expect(res.ok).toBe(false);
    expect(disconnects).toBe(1);
  });

  it("maps a network error to a readable message", async () => {
    const failing = fakeClient({
      authenticateDevice: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    expect(
      await connect({ ...cfg, host: "h", port: "7350" }, "dev", { createClient: () => failing }),
    ).toEqual({ ok: false, message: "Cannot reach the game server (h:7350)" });
  });

  it("fails when the healthcheck payload is not ok", async () => {
    const bad = fakeClient({ rpc: async () => ({ payload: { ok: false } }) });
    expect(await connect(cfg, "dev", { createClient: () => bad })).toEqual({
      ok: false,
      message: "Cannot reach the game server (localhost:7350)",
    });
    expect(disconnects).toBe(1);
  });
});
