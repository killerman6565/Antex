import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { readNumber, readPaste } from "@workspace/production-calc/antex";
import { actor, bad, event, fail, type Q } from "./util";
import { PRICE_NOW } from "./costing";

// One paste box for facts from Excel. Look first (what was understood, what changes from what, which lines could not be used),
// then save, and the last save can be taken back.
const router: IRouter = Router();
const admin = requirePerm("ax.admin");

const COLS: Record<string, { col: string; label: string; kind: "num" | "whole" | "word" }> = {
  pieceWeightGpm: { col: "piece_weight_gpm", label: "grams a metre", kind: "num" }, runRateMpm: { col: "run_rate_mpm", label: "speed", kind: "num" },
  tapesAcross: { col: "tapes_across", label: "tapes across", kind: "whole" }, pricePerM: { col: "price_per_m", label: "price per metre", kind: "num" },
  packaging: { col: "packaging", label: "packaging", kind: "word" }, boxQty: { col: "box_qty", label: "metres per spool", kind: "num" },
  pieceLenCm: { col: "piece_len_cm", label: "piece length, cm", kind: "num" }, widthMm: { col: "width_mm", label: "width, mm", kind: "num" },
  minStockM: { col: "min_stock_m", label: "minimum stock", kind: "num" }, maxStockM: { col: "max_stock_m", label: "maximum stock", kind: "num" },
  dept: { col: "dept", label: "department", kind: "word" }, route: { col: "route", label: "route", kind: "word" }, unit: { col: "unit", label: "sold by", kind: "word" },
  madeFrom: { col: "made_from", label: "cord on the product list", kind: "word" },
};
type Change =
  | { t: "product"; code: string; key: string; from: number | string | null; to: number | string }
  | { t: "recipe"; code: string; material: string; from: number | null; to: number }
  | { t: "price"; material: string; from: number | null; to: number; id?: number };
type Problem = { line: number; message: string };
const MAX = 3000;

async function look(q: Q, raw: unknown) {
  const txt = typeof raw === "string" ? raw : ""; const p = readPaste(txt);
  if (p.problem) throw bad(p.problem);
  if (p.rows.length > MAX) throw bad("Paste at most " + MAX + " lines at a time.");
  const want = (k: string) => [...new Set(p.rows.map((r) => (r.cells[k] || "").trim().toUpperCase()).filter(Boolean))];
  const prods = new Map<string, any>((await q("SELECT *, tapes_checked FROM ax_products WHERE upper(code) = ANY($1::text[])", [want("code")])).map((r: any) => [r.code.toUpperCase(), r]));
  const mats = new Map<string, any>((await q("SELECT m.code, " + PRICE_NOW + "::float AS price FROM ax_materials m WHERE upper(m.code) = ANY($1::text[])", [want("material")])).map((r: any) => [r.code.toUpperCase(), r]));
  const names = async (table: string) => { const m = new Map<string, string>(); for (const r of await q("SELECT key, name FROM " + table)) { m.set(String(r.key).toUpperCase(), r.key); m.set(String(r.name).toUpperCase(), r.key); } return m; };
  const lists: Record<string, Map<string, string>> = { packaging: await names("ax_packaging"), dept: await names("ax_departments"), route: await names("ax_routes"),
    unit: new Map([["M", "m"], ["METRE", "m"], ["METRES", "m"], ["EACH", "each"], ["PIECE", "each"], ["PIECES", "each"]]) };
  // "made from": the cord must be on the list, one step back only
  lists.madeFrom = new Map((await q("SELECT code FROM ax_products WHERE made_from = '' AND upper(code) = ANY($1::text[])", [want("madeFrom")])).map((r: any) => [r.code.toUpperCase(), r.code]));
  const usedAsCord = new Set((await q("SELECT DISTINCT made_from FROM ax_products WHERE made_from <> ''")).map((r: any) => r.made_from));
  const bom = new Map<string, number>((await q("SELECT product_code, material_code, kg_per_100m::float AS kg FROM ax_bom WHERE upper(product_code) = ANY($1::text[])", [want("code")])).map((r: any) => [r.product_code + "|" + r.material_code, r.kg]));

  const changes = new Map<string, Change>(); const problems: Problem[] = []; let same = 0;
  for (const r of p.rows) {
    const c = r.cells; const out: [string, Change][] = []; const wrong: string[] = [];
    const num = (k: string, label: string, whole = false) => {
      const n = readNumber(c[k], { whole }); if (n === null) return null;
      if (typeof n === "string") { wrong.push(label + ": " + n); return null; }
      if (!(n > 0) || (whole && n > 64)) { wrong.push(label + " " + c[k] + " is out of range."); return null; }
      return n;
    };
    const code = (c.code || "").trim(), mat = (c.material || "").trim();
    const prod = code ? prods.get(code.toUpperCase()) : undefined; const m = mat ? mats.get(mat.toUpperCase()) : undefined;
    if (code && !prod) wrong.push(code + " is not on the product list.");
    if (mat && !m) wrong.push(mat + " is not on the raw material list.");
    if (!code && !mat) wrong.push("No code on this line.");
    if (c.kgPer100m && !(code && mat)) wrong.push("A recipe line needs a product code and a material.");
    if (c.pricePerKg && !mat) wrong.push("A price per kg needs a material.");
    if (prod) for (const [k, d] of Object.entries(COLS)) {
      if (!c[k]) continue;
      let to: number | string | null;
      if (d.kind === "word") { to = lists[k].get(c[k].trim().toUpperCase()) ?? null; if (to === null) wrong.push(c[k] + " is not a " + d.label + " on the list."); }
      else to = num(k, d.label, d.kind === "whole");
      if (to === null) continue;
      const was = prod[d.col] === null || prod[d.col] === "" ? null : d.kind === "word" ? String(prod[d.col]) : Number(prod[d.col]);
      // typing "1 tape" for a product nobody has looked at changes nothing on screen, but it does answer the question
      if (was === to && !(k === "tapesAcross" && !prod.tapes_checked)) same++;
      else out.push(["p|" + prod.code + "|" + k, { t: "product", code: prod.code, key: k, from: was, to }]);
    }
    if (prod) {
      const set = (k: string) => (out.find(([key]) => key === "p|" + prod.code + "|" + k)?.[1] as any)?.to;
      const cord = set("madeFrom");
      if (cord === prod.code) wrong.push(prod.code + " cannot be made from itself.");
      else if (cord && usedAsCord.has(prod.code)) wrong.push(prod.code + " is used to make something else, so it cannot itself be made from something.");
      if ((set("unit") ?? prod.unit) === "each" && !(Number(set("pieceLenCm") ?? prod.piece_len_cm) > 0)) wrong.push(prod.code + " is sold by the piece, so it needs the length of one piece.");
    }
    if (prod && m && c.kgPer100m) { const to = num("kgPer100m", "kg per 100 m"); if (to !== null) { if (to > 500) wrong.push("kg per 100 m " + c.kgPer100m + " is out of range."); else { const was = bom.get(prod.code + "|" + m.code) ?? null; if (was === to) same++; else out.push(["r|" + prod.code + "|" + m.code, { t: "recipe", code: prod.code, material: m.code, from: was, to }]); } } }
    if (m && c.pricePerKg) { const to = num("pricePerKg", "price per kg"); if (to !== null) { if (m.price === to) same++; else out.push(["$|" + m.code, { t: "price", material: m.code, from: m.price, to }]); } }
    if (wrong.length) problems.push({ line: r.line, message: wrong.join(" ") });   // a line with anything wrong is left out whole
    else for (const [k, v] of out) changes.set(k, v);
  }
  return { changes: [...changes.values()], problems, same, lines: p.rows.length, ignored: p.ignored };
}

router.post("/preview", admin, async (req, res) => {
  try {
    const r = await look((s, v) => query(s, v as unknown[]), req.body && req.body.text);
    const label = (c: Change) => (c.t === "product" ? COLS[c.key].label : c.t === "recipe" ? "recipe, kg per 100 m of " + c.material : "price per kg");
    res.json({ lines: r.lines, same: r.same, ignored: r.ignored, problems: r.problems.slice(0, 50), problemCount: r.problems.length, total: r.changes.length,
      changes: r.changes.slice(0, 200).map((c) => ({ code: c.t === "price" ? c.material : c.code, what: label(c), from: c.from, to: c.to })) });
  } catch (e) { fail(res, e); }
});

const setRecipe = async (q: Q, code: string, material: string, kg: number | null) => (kg === null ? q("DELETE FROM ax_bom WHERE product_code = $1 AND material_code = $2", [code, material])
  : q("INSERT INTO ax_bom (product_code, material_code, kg_per_100m) VALUES ($1,$2,$3) ON CONFLICT (product_code, material_code) DO UPDATE SET kg_per_100m = excluded.kg_per_100m", [code, material, kg]));
const priceNow = (q: Q, material: string) => q("UPDATE ax_materials m SET price_per_kg = coalesce(" + PRICE_NOW + ", m.price_per_kg), price_at = now() WHERE m.code = $1", [material]);

router.post("/", admin, async (req, res) => {
  try {
    const who = actor(req);
    const out = await withTx(async (q) => {
      await q("SELECT pg_advisory_xact_lock(hashtext('ax_imports'))");
      const r = await look(q, req.body && req.body.text);
      if (!r.changes.length) throw bad("There is nothing to change.");
      const undo: any[] = [];
      for (const c of r.changes) {
        if (c.t === "product") {
          const d = COLS[c.key];
          const was = (await q("SELECT rate_source, tapes_checked FROM ax_products WHERE code = $1 FOR UPDATE", [c.code]))[0];
          await q("UPDATE ax_products SET " + d.col + " = $2" + (c.key === "runRateMpm" ? ", rate_source = 'confirmed'" : c.key === "tapesAcross" ? ", tapes_checked = TRUE" : "") + ", updated_at = now() WHERE code = $1", [c.code, c.to]);
          undo.push({ ...c, rateSource: c.key === "runRateMpm" ? was.rate_source : undefined, tapesChecked: c.key === "tapesAcross" ? was.tapes_checked : undefined });
        } else if (c.t === "recipe") { await setRecipe(q, c.code, c.material, c.to); undo.push(c); }
        else {
          const id = (await q("INSERT INTO ax_material_prices (material_code, price_per_kg, source, note, by, effective_from) VALUES ($1,$2,'manual','Pasted',$3,(now() AT TIME ZONE 'Africa/Johannesburg')::date) RETURNING id", [c.material, c.to, who]))[0].id;
          await priceNow(q, c.material); undo.push({ ...c, id });
        }
      }
      const summary = r.changes.length + " value" + (r.changes.length === 1 ? "" : "s") + " from " + r.lines + " pasted line" + (r.lines === 1 ? "" : "s");
      const id = (await q("INSERT INTO ax_imports (by, summary, undo) VALUES ($1,$2,$3::jsonb) RETURNING id", [who, summary, JSON.stringify(undo)]))[0].id;
      await event("product", who, "Pasted from Excel: " + summary, {}, q);
      return { id, changed: r.changes.length, leftOut: r.problems.length };
    });
    res.status(201).json(out);
  } catch (e) { fail(res, e); }
});

router.get("/last", admin, async (_req, res) => {
  try { res.json((await query("SELECT id, at, by, summary FROM ax_imports WHERE undone_at IS NULL ORDER BY id DESC LIMIT 1"))[0] || null); } catch (e) { fail(res, e); }
});

router.post("/:id/undo", admin, async (req, res) => {
  try {
    const who = actor(req);
    const out = await withTx(async (q) => {
      await q("SELECT pg_advisory_xact_lock(hashtext('ax_imports'))");
      const last = (await q("SELECT id, summary, undo FROM ax_imports WHERE undone_at IS NULL ORDER BY id DESC LIMIT 1"))[0];
      if (!last || String(last.id) !== req.params.id) throw bad("Only the last paste can be taken back.");
      let back = 0; const kept: string[] = [];
      for (const c of [...(last.undo as any[])].reverse()) {
        // a value somebody has changed since is left alone
        if (c.t === "product") {
          const d = COLS[c.key]; const now = (await q("SELECT " + d.col + " AS v FROM ax_products WHERE code = $1 FOR UPDATE", [c.code]))[0];
          if (!now || (d.kind === "word" ? String(now.v) !== String(c.to) : Number(now.v) !== Number(c.to))) { kept.push(c.code + " " + d.label); continue; }
          const v: unknown[] = [c.code, c.from === null ? (d.kind === "word" ? "" : c.key === "tapesAcross" ? 1 : null) : c.from];
          let extra = "";
          if (c.key === "runRateMpm") { v.push(c.rateSource || ""); extra = ", rate_source = $3"; }
          if (c.key === "tapesAcross") { v.push(!!c.tapesChecked); extra = ", tapes_checked = $3"; }
          await q("UPDATE ax_products SET " + d.col + " = $2" + extra + ", updated_at = now() WHERE code = $1", v);
        } else if (c.t === "recipe") {
          const now = (await q("SELECT kg_per_100m::float AS kg FROM ax_bom WHERE product_code = $1 AND material_code = $2", [c.code, c.material]))[0];
          if (!now || now.kg !== c.to) { kept.push(c.code + " recipe"); continue; }
          await setRecipe(q, c.code, c.material, c.from);
        } else {
          await q("DELETE FROM ax_material_prices WHERE id = $1", [c.id]);
          await q("UPDATE ax_materials m SET price_per_kg = coalesce(" + PRICE_NOW + ", $2::numeric), price_at = now() WHERE m.code = $1", [c.material, c.from]);
        }
        back++;
      }
      await q("UPDATE ax_imports SET undone_at = now(), undone_by = $2 WHERE id = $1", [last.id, who]);
      await event("product", who, "Paste taken back: " + last.summary + (kept.length ? ". Left alone, changed since: " + kept.slice(0, 10).join(", ") : ""), {}, q);
      return { back, kept };
    });
    res.json(out);
  } catch (e) { fail(res, e); }
});

export default router;
