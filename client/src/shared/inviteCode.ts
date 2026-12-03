/** Mirrors server/rules/invite.go. The server is the authority; this only helps the UI. */
export const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const INVITE_CODE_LENGTH = 6;

/** Upper-cases, drops spaces and dashes; null unless 6 characters from the alphabet. */
export function normalizeInviteCode(raw: string): string | null {
  let out = "";
  for (const ch of raw.toUpperCase()) {
    if (ch === " " || ch === "-" || ch === "\t") continue;
    if (!INVITE_ALPHABET.includes(ch)) return null;
    out += ch;
  }
  return out.length === INVITE_CODE_LENGTH ? out : null;
}
