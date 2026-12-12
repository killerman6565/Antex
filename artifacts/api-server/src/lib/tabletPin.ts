import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

// Four-digit PINs for the shared tablets. A PIN only decides whose NAME a tablet records for the next saves. It is not a sign-in:
// the tablet itself stays signed in with its shared account. The hash is kept in Clerk privateMetadata.pinHash (server only,
// never sent to a browser), so no database change is needed.

export const PIN_RE = /^[0-9]{4}$/;
export const isValidPin = (pin: unknown): pin is string => typeof pin === "string" && PIN_RE.test(pin);

const SCRYPT = { N: 16384, r: 8, p: 1 };
const KEY_LEN = 32;

/** "scrypt$<salt hex>$<hash hex>". A new random salt every time, so two people with the same PIN get different hashes. */
export function hashPin(pin: string, salt: Buffer = randomBytes(16)): string {
  if (!isValidPin(pin)) throw new Error("A PIN is exactly four digits.");
  const key = scryptSync(pin, salt, KEY_LEN, SCRYPT);
  return "scrypt$" + salt.toString("hex") + "$" + key.toString("hex");
}

/** True when the PIN matches the stored hash. A malformed hash or PIN is simply false. */
export function verifyPin(pin: unknown, stored: unknown): boolean {
  if (!isValidPin(pin) || typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  try {
    const salt = Buffer.from(parts[1], "hex"), want = Buffer.from(parts[2], "hex");
    if (!salt.length || want.length !== KEY_LEN) return false;
    return timingSafeEqual(scryptSync(pin, salt, KEY_LEN, SCRYPT), want);
  } catch { return false; }
}

/**
 * Wrong-PIN limiter, in memory (it resets when the server restarts, and each server instance counts for itself): after `max` wrong tries
 * that person is locked for `lockMs`. The clock is passed in so a check can move time without waiting.
 */
export function createPinLimiter(now: () => number = Date.now, max = 5, lockMs = 5 * 60_000) {
  const state = new Map<string, { fails: number; until: number; last: number }>();
  return {
    /** Minutes left on a lock (rounded up), or 0 when the person may try. */
    lockedMinutes(key: string): number {
      const s = state.get(key); if (!s) return 0;
      const left = s.until - now();
      if (left > 0) return Math.ceil(left / 60_000);
      // A finished lock, or old wrong tries, are forgotten.
      if (s.until || now() - s.last > lockMs) state.delete(key);
      return 0;
    },
    /** Records a wrong PIN. Returns the minutes locked for when this was the last try allowed, else 0. */
    fail(key: string): number {
      const s = state.get(key) || { fails: 0, until: 0, last: 0 };
      if ((s.until && s.until <= now()) || (!s.until && s.last && now() - s.last > lockMs)) { s.until = 0; s.fails = 0; }
      s.fails += 1; s.last = now();
      if (s.fails >= max) { s.until = now() + lockMs; s.fails = 0; }
      state.set(key, s);
      return s.until > now() ? Math.ceil(lockMs / 60_000) : 0;
    },
    /** A right PIN clears the count. */
    ok(key: string): void { state.delete(key); },
  };
}
export const pinLimiter = createPinLimiter();
