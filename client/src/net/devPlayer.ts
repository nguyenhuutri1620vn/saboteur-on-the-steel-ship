/**
 * Dev builds only: `?player=N` gives each browser tab its own account so several
 * players can be tested on one computer (tabs share localStorage, hence the device id).
 */
export function devDeviceId(baseId: string, search: string, isDev: boolean): string {
  if (!isDev) return baseId;
  const n = new URLSearchParams(search).get("player");
  return n && /^\d{1,2}$/.test(n) ? `${baseId}-p${n}` : baseId;
}
