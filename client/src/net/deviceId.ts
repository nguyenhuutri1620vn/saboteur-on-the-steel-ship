const STORAGE_KEY = "steelmutiny.deviceId";

/**
 * Returns a stable anonymous device id (players have no accounts).
 * Storage can be null or throw (e.g. Safari private mode); then a fresh id is used for this session.
 */
export function getOrCreateDeviceId(
  storage: Pick<Storage, "getItem" | "setItem"> | null,
  makeId: () => string,
): string {
  try {
    const existing = storage?.getItem(STORAGE_KEY);
    if (existing) return existing;
    const id = makeId();
    storage?.setItem(STORAGE_KEY, id);
    return id;
  } catch {
    return makeId();
  }
}
