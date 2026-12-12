import { clearReasonCache } from "../lib/reasons";
import { Router, type IRouter } from "express";
import { randomUUID } from "node:crypto";
import { query } from "../lib/pg";
import { audit } from "../lib/audit";
import { requireAdmin } from "../lib/authorization";

// Every list of reasons in one place (late, lost time, defect, reject, recut, downtime, adjustment, return, dispute, date change, lost quote).
// Anyone signed in may read a list; only an administrator may add or change a reason. A reason is switched off, never deleted,
// so old records keep their wording.
const router: IRouter = Router();
export const REASON_KINDS = ["late", "lost_time", "defect", "reject", "recut", "downtime", "adjustment", "return", "dispute", "date_change", "lost_quote", "absence", "invoice_dispute", "ncr_cause", "call_type"] as const;
const text = (v: unknown, n: number) => String(v === undefined || v === null ? "" : v).trim().slice(0, n);
const view = (r: any) => ({ id: r.id, kind: r.kind, code: r.code, name: r.name, flags: r.flags || {}, position: r.position, active: r.active });
const flagsOf = (v: unknown): Record<string, boolean> => {
  const out: Record<string, boolean> = {};
  if (v && typeof v === "object") for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (/^[a-zA-Z]{1,30}$/.test(k)) out[k] = x === true;
  return out;
};

router.get("/reasons", async (req, res) => {
  const kind = text(req.query.kind, 30);
  const all = req.query.all === "1";
  if (kind && !(REASON_KINDS as readonly string[]).includes(kind)) { res.status(400).json({ error: "Unknown kind of reason." }); return; }
  try {
    const rows = await query(
      "SELECT * FROM reason_codes WHERE ($1 = '' OR kind = $1) AND ($2 OR active) ORDER BY kind, position, name",
      [kind, all],
    );
    res.json({ reasons: rows.map(view), kinds: REASON_KINDS });
  } catch { res.status(503).json({ error: "Reasons could not be read." }); }
});

router.post("/reasons", requireAdmin, async (req, res) => {
  const b = req.body || {};
  const kind = text(b.kind, 30);
  const name = text(b.name, 120);
  const code = text(b.code, 40) || name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);
  if (!(REASON_KINDS as readonly string[]).includes(kind) || !name || !code) { res.status(400).json({ error: "A kind and a name are required." }); return; }
  try {
    const rows = await query(
      "INSERT INTO reason_codes (id, kind, code, name, flags, position) VALUES ($1,$2,$3,$4,$5, COALESCE((SELECT MAX(position) + 1 FROM reason_codes WHERE kind = $2), 0)) RETURNING *",
      [randomUUID().replace(/-/g, "").slice(0, 12), kind, code, name, JSON.stringify(flagsOf(b.flags))],
    );
    clearReasonCache();
    await audit(req, "reason.add", "reason", rows[0].id, undefined, view(rows[0]));
    res.status(201).json(view(rows[0]));
  } catch (e: any) {
    if (e && e.code === "23505") { res.status(409).json({ error: "That code is already used for this kind of reason." }); return; }
    res.status(503).json({ error: "The reason could not be saved." });
  }
});

router.put("/reasons/:id", requireAdmin, async (req, res) => {
  const b = req.body || {};
  const id = text(req.params.id, 40);
  try {
    const before = await query("SELECT * FROM reason_codes WHERE id = $1", [id]);
    if (!before.length) { res.status(404).json({ error: "That reason does not exist." }); return; }
    const cur = before[0];
    const rows = await query(
      "UPDATE reason_codes SET name = $2, flags = $3, position = $4, active = $5 WHERE id = $1 RETURNING *",
      [id, text(b.name, 120) || cur.name, JSON.stringify(b.flags === undefined ? cur.flags : flagsOf(b.flags)), Number.isInteger(b.position) ? b.position : cur.position, b.active === undefined ? cur.active : b.active === true],
    );
    clearReasonCache();
    await audit(req, "reason.change", "reason", id, view(cur), view(rows[0]));
    res.json(view(rows[0]));
  } catch { res.status(503).json({ error: "The reason could not be saved." }); }
});

export default router;
