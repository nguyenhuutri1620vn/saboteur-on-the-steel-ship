import { describe, expect, it } from "vitest";
import { loadNetConfig } from "./config";

const page = (hostname: string, protocol = "http:", port = "5180") => ({ hostname, protocol, port });

describe("loadNetConfig", () => {
  it("defaults host to the page hostname so phones on LAN work", () => {
    expect(loadNetConfig({}, page("192.168.1.20"))).toEqual({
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
      page("x"),
    );
    expect(c).toEqual({ host: "a.b", port: "443", useSSL: true, serverKey: "k" });
    expect(loadNetConfig({ VITE_NAKAMA_SSL: "1" }, page("x")).useSSL).toBe(false);
  });

  it("treats empty env strings as unset", () => {
    expect(loadNetConfig({ VITE_NAKAMA_HOST: "", VITE_NAKAMA_PORT: "" }, page("h"))).toMatchObject({
      host: "h",
      port: "7350",
    });
  });

  it("same-origin mode takes host, port and TLS from the page (tunnel playtests)", () => {
    const env = { VITE_NAKAMA_SAME_ORIGIN: "true", VITE_NAKAMA_SERVER_KEY: "k", VITE_NAKAMA_PORT: "7350" };
    expect(loadNetConfig(env, page("abc.trycloudflare.com", "https:", ""))).toEqual({
      host: "abc.trycloudflare.com",
      port: "443",
      useSSL: true,
      serverKey: "k",
    });
    expect(loadNetConfig(env, page("localhost", "http:", "8080"))).toMatchObject({ port: "8080", useSSL: false });
    expect(loadNetConfig(env, page("localhost", "http:", ""))).toMatchObject({ port: "80" });
  });
});
