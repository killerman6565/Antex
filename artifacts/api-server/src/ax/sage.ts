import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { matchSage, readSageList } from "@workspace/production-calc/antex";
import { actor, bad, event, fail, text, type Q } from "./util";

// Their codes in Sage. A list is pasted from Sage, the app suggests which line is which of ours, and a person accepts. Nothing is guessed into the data.
const router: IRouter = Router();
const edit = requirePerm("ax.edit");
const KINDS = {
  customers: { word: "customer", ours: "SELECT id::text AS key, name, '' AS code, sage_code AS \"sageCode\" FROM ax_customers WHERE active ORDER BY name", set: "UPDATE ax_customers SET sage_code = $2 WHERE id = $1::int", fuzzy: true },
  // products are thousands, and their Sage item code is usually their own code: matched by code and exact name only
  products: { word: "product", ours: "SELECT code AS key, name, code, sage_code AS \"sageCode\" FROM ax_products WHERE live ORDER BY code", set: "UPDATE ax_products SET sage_code = $2, updated_at = now() WHERE code = $1", fuzzy: false },
} as const;
const kindOf = (k: unknown) => { const v = KINDS[String(k) as keyof typeof KINDS]; if (!v) throw bad("Choose customers or products."); return v; };
type Ours = { key: string; name: string; code: string; sageCode: string };

router.post("/match", edit, async (req, res) => {
  try {
    const kind = kindOf(req.body && req.body.kind); const list = readSageList(typeof req.body.text === "string" ? req.body.text : "");
    if (list.problem) throw bad(list.problem);
    if (list.rows.length > 6000) throw bad("Paste at most 6000 lines at a time.");
    const all = (await query(kind.ours)) as Ours[];
    const used = new Set(all.map((o) => o.sageCode.toUpperCase()).filter(Boolean));
    const open = all.filter((o) => !o.sageCode); const theirs = list.rows.filter((r) => !used.has(r.code.toUpperCase()));
    const names = new Map(all.map((o) => [o.key, o.name]));
    const matches = matchSage(open, theirs, kind.fuzzy).map((m) => ({ ...m, name: names.get(m.key) }));
    const hit = new Set(matches.map((m) => m.key)), taken = new Set(matches.map((m) => m.sageCode));
    const unmatched = open.filter((o) => !hit.has(o.key)).map((o) => ({ key: o.key, name: o.name }));
    const unused = theirs.filter((t) => !taken.has(t.code)).map((t) => ({ code: t.code, name: t.name }));
    res.json({ lines: list.rows.length, already: all.length - open.length, total: all.length, matches, unmatched, unusedCount: unused.length, unused: unused.slice(0, 500) });
  } catch (e) { fail(res, e); }
});

router.post("/accept", edit, async (req, res) => {
  try {
    const kind = kindOf(req.body && req.body.kind);
    const pairs: { key: string; sageCode: string }[] = (Array.isArray(req.body.pairs) ? req.body.pairs : []).map((p: any) => ({ key: text(p && p.key, 80), sageCode: text(p && p.sageCode, 40) })).filter((p: any) => p.key && p.sageCode);
    if (!pairs.length) throw bad("Tick at least one match first.");
    if (new Set(pairs.map((p) => p.sageCode.toUpperCase())).size !== pairs.length) throw bad("The same Sage code is ticked twice.");
    const all = (await query(kind.ours)) as Ours[];
    const keys = new Set(pairs.map((p) => p.key));
    const clash = all.find((o) => o.sageCode && !keys.has(o.key) && pairs.some((p) => p.sageCode.toUpperCase() === o.sageCode.toUpperCase()));
    if (clash) throw bad("Sage code " + clash.sageCode + " is already on " + clash.name + ".");
    const known = new Set(all.map((o) => o.key)); const good = pairs.filter((p) => known.has(p.key));
    await withTx(async (q: Q) => {
      for (const p of good) await q(kind.set, [p.key, p.sageCode]);
      await event("settings", actor(req), "Sage codes: " + good.length + " " + kind.word + (good.length === 1 ? "" : "s") + " matched", {}, q);
    });
    res.json({ saved: good.length });
  } catch (e) { fail(res, e); }
});

/** Who still has no Sage code: the list to chase. */
router.get("/unmatched", edit, async (req, res) => {
  try {
    const kind = kindOf(req.query.kind);
    res.json(((await query(kind.ours)) as Ours[]).filter((o) => !o.sageCode).map((o) => ({ key: o.key, name: o.name })));
  } catch (e) { fail(res, e); }
});

export default router;
