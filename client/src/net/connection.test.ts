import { describe, expect, it } from "vitest";
import { connect, type ClientLike } from "./connection";
import type { NetConfig } from "./config";

const cfg: NetConfig = { host: "localhost", port: "7350", useSSL: false, serverKey: "defaultkey" };

function fakeClient(overrides: Partial<ClientLike> = {}): ClientLike {
  return {
    authenticateDevice: async () => ({}) as never,
    createSocket: () => ({ connect: async () => ({}) as never }),
    rpc: async () => ({ payload: { ok: true, version: "0.1.0" } }),
    ...overrides,
  };
}

describe("connect", () => {
  it("returns serverVersion from the healthcheck RPC", async () => {
    expect(await connect(cfg, "dev", { createClient: () => fakeClient() })).toEqual({
      ok: true,
      serverVersion: "0.1.0",
    });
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
  });
});
