// Small helpers for reading what a request sent and answering errors.
export type Q = (text: string, params?: unknown[]) => Promise<any[]>;
export const saToday = () => new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);
export const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
export const text = (v: unknown, n = 200) => String(v === undefined || v === null ? "" : v).trim().slice(0, n);
export const num = (v: unknown): number | null => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
// Answers an error. Input the database refuses (a word where a number was expected, a date that does not exist, a missing required value) is a 400, a clash with something that already exists is a 409: neither is a server fault, and neither shows the database's own wording.
export const fail = (res: any, e: any) => {
  const code = String((e && e.code) || "");
  if (!(e && e.status) && /^22/.test(code) || code === "23502") { res.status(400).json({ error: "Some of what was entered is not in the right form (a number, a date or text was expected, or something required is missing)." }); return; }
  if (!(e && e.status) && (code === "23505" || code === "23503")) { res.status(409).json({ error: code === "23505" ? "That already exists." : "That cannot be done because other records depend on it, or it points at something that does not exist." }); return; }
  res.status(e && e.status ? e.status : 500).json({ error: e && e.message ? e.message : "Server error" });
};
/** Rounds to cents, half away from zero, without the float slip that makes 1.005 come out as 1.00 (the decimal digits are shifted as text, not by multiplying). */
export const round2 = (n: number): number => {
  if (!Number.isFinite(n)) return n;
  const a = Math.abs(n), s = String(a);
  if (s.includes("e")) return Math.round(n * 100) / 100;
  const r = Number(Math.round(Number(s + "e2")) + "e-2");
  return n < 0 ? -r : r;
};
export const bad = (message: string) => Object.assign(new Error(message), { status: 400 });
export const missing = (what: string) => Object.assign(new Error(what + " not found"), { status: 404 });
export const dmy = (iso: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso); return m ? m[3] + "/" + m[2] + "/" + m[1] : iso; };
