type NameStorage = Pick<Storage, "getItem" | "setItem">;

const KEY = "steelmutiny.name";
export const MAX_NAME_LENGTH = 16;

/** Last used display name, or "" if none or storage is unavailable. */
export function loadName(storage: NameStorage | null): string {
  try {
    return (storage?.getItem(KEY) ?? "").slice(0, MAX_NAME_LENGTH);
  } catch {
    return "";
  }
}

/** Remembers the display name; storage failures are ignored. */
export function saveName(storage: NameStorage | null, name: string): void {
  try {
    storage?.setItem(KEY, name.trim().slice(0, MAX_NAME_LENGTH));
  } catch {
    // Safari private mode etc.: not remembering the name is fine.
  }
}
