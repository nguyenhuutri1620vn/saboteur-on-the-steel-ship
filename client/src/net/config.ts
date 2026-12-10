/** Where and how the client reaches the Nakama server. */
export interface NetConfig {
  host: string;
  port: string;
  useSSL: boolean;
  serverKey: string;
}

const DEFAULT_PORT = "7350";
const DEFAULT_SERVER_KEY = "defaultkey";

/** The parts of `window.location` the config needs. */
export interface PageLocation {
  hostname: string;
  port: string;
  protocol: string;
}

/**
 * Builds the network config from Vite env vars.
 *
 * Default (dev): the host is the page's own hostname on port 7350, so a phone opening
 * http://<lan-ip>:5180 reaches Nakama on that same machine.
 *
 * `VITE_NAKAMA_SAME_ORIGIN=true` (playtest build): Nakama sits behind the same origin as
 * the page (a reverse proxy forwards /v2 and /ws), so host, port and TLS all come from the
 * page URL. One build then works behind any tunnel URL, even a random one.
 */
export function loadNetConfig(env: Record<string, string | undefined>, page: PageLocation): NetConfig {
  const pick = (key: string): string | undefined => env[key] || undefined;
  const serverKey = pick("VITE_NAKAMA_SERVER_KEY") ?? DEFAULT_SERVER_KEY;
  if (env.VITE_NAKAMA_SAME_ORIGIN === "true") {
    const useSSL = page.protocol === "https:";
    return { host: page.hostname, port: page.port || (useSSL ? "443" : "80"), useSSL, serverKey };
  }
  return {
    host: pick("VITE_NAKAMA_HOST") ?? page.hostname,
    port: pick("VITE_NAKAMA_PORT") ?? DEFAULT_PORT,
    useSSL: env.VITE_NAKAMA_SSL === "true",
    serverKey,
  };
}
