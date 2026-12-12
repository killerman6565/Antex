// Pure helpers for the version of each shared list (see store.ts). No database here, so they can be checked on their own.

// Every key with its version, 0 for one never written since versions began. doc is the stored object of key to number.
export function versionsOf(doc: unknown, keys: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of keys) {
    const n = doc && typeof doc === "object" ? Number((doc as Record<string, unknown>)[k]) : 0;
    out[k] = isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  return out;
}

// The version a save was based on, from ?baseVersion=. The body of a list save is the list itself, so it cannot carry it.
// undefined: not sent (an old screen, an internal caller), so no check. null: not a whole number, a bad request.
export function baseVersionOf(raw: unknown): number | undefined | null {
  if (raw === undefined || raw === "") return undefined;
  return /^\d{1,9}$/.test(String(raw)) ? parseInt(String(raw), 10) : null;
}
