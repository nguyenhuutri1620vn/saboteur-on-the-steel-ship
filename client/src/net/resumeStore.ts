type ResumeStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const KEY = "steelmutiny.resume";

/** The room this tab is in, so a reload (iOS often discards background tabs) can rejoin it (R10). */
export interface ResumeInfo {
  matchId: string;
  name: string;
}

export function saveResume(storage: ResumeStorage | null, info: ResumeInfo): void {
  try {
    storage?.setItem(KEY, JSON.stringify(info));
  } catch {
    // Private mode etc.: a reload then lands on the menu, which is fine.
  }
}

export function loadResume(storage: ResumeStorage | null): ResumeInfo | null {
  try {
    const v: unknown = JSON.parse(storage?.getItem(KEY) ?? "null");
    if (typeof v !== "object" || v === null) return null;
    const { matchId, name } = v as { matchId?: unknown; name?: unknown };
    return typeof matchId === "string" && typeof name === "string" ? { matchId, name } : null;
  } catch {
    return null;
  }
}

export function clearResume(storage: ResumeStorage | null): void {
  try {
    storage?.removeItem(KEY);
  } catch {
    // ignore
  }
}
