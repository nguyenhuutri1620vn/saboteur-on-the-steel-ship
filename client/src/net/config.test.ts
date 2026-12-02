import { describe, expect, it } from "vitest";
import { loadNetConfig } from "./config";

describe("loadNetConfig", () => {
  it("defaults host to the page hostname so phones on LAN work", () => {
    expect(loadNetConfig({}, "192.168.1.20")).toEqual({
      host: "192.168.1.20",
      port: "7350",
      useSSL: false,
      serverKey: "defaultkey",
    });
  });

  it("reads env overrides; SSL only for the string 'true'", () => {
    const c = loadNetConfig(
      {
        VITE_NAKAMA_HOST: "a.b",
        VITE_NAKAMA_PORT: "443",
        VITE_NAKAMA_SSL: "true",
        VITE_NAKAMA_SERVER_KEY: "k",
      },
      "x",
    );
    expect(c).toEqual({ host: "a.b", port: "443", useSSL: true, serverKey: "k" });
    expect(loadNetConfig({ VITE_NAKAMA_SSL: "1" }, "x").useSSL).toBe(false);
  });

  it("treats empty env strings as unset", () => {
    expect(loadNetConfig({ VITE_NAKAMA_HOST: "", VITE_NAKAMA_PORT: "" }, "h")).toMatchObject({
      host: "h",
      port: "7350",
    });
  });
});
