/** Where and how the client reaches the Nakama server. */
export interface NetConfig {
  host: string;
  port: string;
  useSSL: boolean;
  serverKey: string;
}

const DEFAULT_PORT = "7350";
const DEFAULT_SERVER_KEY = "defaultkey";

/**
 * Builds the network config from Vite env vars. The host defaults to the page's own
 * hostname so a phone opening http://<lan-ip>:5173 reaches Nakama on that same machine.
 */
export function loadNetConfig(
  env: Record<string, string | undefined>,
  pageHostname: string,
): NetConfig {
  const pick = (key: string): string | undefined => env[key] || undefined;
  return {
    host: pick("VITE_NAKAMA_HOST") ?? pageHostname,
    port: pick("VITE_NAKAMA_PORT") ?? DEFAULT_PORT,
    useSSL: env.VITE_NAKAMA_SSL === "true",
    serverKey: pick("VITE_NAKAMA_SERVER_KEY") ?? DEFAULT_SERVER_KEY,
  };
}
