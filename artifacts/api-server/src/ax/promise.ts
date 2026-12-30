import { query } from "../lib/pg";
import { nextDocNo } from "../lib/docNumbers";
import { addDays, daysBetween, saDay } from "@workspace/production-calc/antex";
import { loadCtx, previewDraft, rateFor, type DraftPreview } from "./engine";
import { makeQueueJob } from "./orders";
import { yarnFor } from "./materials";
import { allPlaces, balances } from "./places";
import { bad, missing, r1, settings, settingNum, type Q } from "./util";

// "Can we take this order, and by when?" The new line is put into the queue, the real planner drafts the department (queue, changeovers, splits and prep), the finish is read,
// and everything is rolled back. Nothing is saved. Finished stock comes off first; yarn that is short is named, because a date means nothing without it.

export async function promiseDate(code: string, metres: number, due: string | null, who: string) {
  const p = (await query("SELECT code, name, dept, run_rate_mpm FROM ax_products WHERE code = $1", [code]))[0]; if (!p) throw missing("Product");
  if (!(metres > 0)) throw bad("Enter how much.");
  const ctx = await loadCtx(); const st = await settings(); const pack = settingNum(st, "packLeadDays", 1);
  const free = Number((await query("SELECT coalesce(sum(metres),0) AS m FROM ax_units WHERE kind = 'unit' AND status = 'stock' AND product_code = $1", [code]))[0].m);
  const fromStockM = r1(Math.min(metres, Math.max(0, free))), toMakeM = r1(metres - fromStockM);
  const names = new Map((await allPlaces()).map((x) => [x.key, x.name]));
  const away = (await balances()).filter((a) => a.productCode === code && a.unit === "m" && a.qty > 0).map((a) => ({ place: names.get(a.warehouse) || a.warehouse, metres: a.qty }));
  const base = { product: p.code, name: p.name, metres, due, fromStockM, toMakeM, away };
  if (toMakeM <= 0) { const today = saDay(new Date()); return { ...base, ready: today, meets: due ? today <= due : null, start: null, machines: [], yarn: { hasRecipe: true, short: [] }, pushes: [], estimate: false, cannot: "" }; }

  let myOrder = 0, myNo = "";
  const add = async (q: Q) => {
    const no = await nextDocNo("ORD", q, 5);
    const o = (await q("INSERT INTO ax_orders (no, customer, due, source, stock_order, notes, created_by) VALUES ($1,'Date check',$2,'back_office',FALSE,'',$3) RETURNING id", [no, due, who]))[0];
    const line = (await q("INSERT INTO ax_order_lines (order_id, line_no, product_code, product_name, dept, qty, unit, due) VALUES ($1,1,$2,$3,$4,$5,'m',$6) RETURNING *", [o.id, p.code, p.name, p.dept, toMakeM, due]))[0];
    myOrder = o.id; myNo = (await makeQueueJob(q, o.id, line, { customer: "Date check", due }, who)).no;
  };
  const without = await previewDraft(p.dept, who);
  const withIt: DraftPreview = await previewDraft(p.dept, who, add);
  const mine = withIt.jobs.filter((j) => j.orderId === myOrder);
  const skipped = withIt.skipped.find((s) => s.no === myNo);
  const yarn = await yarnFor(code, toMakeM, settingNum(st, "yarnAllowancePct", 5));
  if (!mine.length) return { ...base, ready: null, meets: false, start: null, machines: [], yarn, pushes: [], estimate: false, cannot: skipped?.reason || "No machine can make this." };
  const end = mine.reduce((a, j) => (j.end > a ? j.end : a), mine[0].end), start = mine.reduce((a, j) => (j.start < a ? j.start : a), mine[0].start);
  const ready = addDays(saDay(new Date(end)), pack); // the same rule that calls an order late
  // jobs already on those machines, and drafted ones that go first
  const codes = [...new Set(mine.map((j) => j.machine))];
  const on = await query("SELECT machine, count(*)::int AS n FROM ax_jobs WHERE machine = ANY($1::text[]) AND kind = 'main' AND status IN ('planned','ready','running','stopped') GROUP BY machine", [codes]);
  const machines = codes.map((m) => ({ code: m, ahead: Number(on.find((x: any) => x.machine === m)?.n || 0) + withIt.jobs.filter((j) => j.machine === m && j.orderId !== myOrder && j.start < mine.find((x) => x.machine === m)!.start).length }));
  // orders that would now miss their date because this one took their place
  const lateBefore = new Set(without.jobs.filter((j) => j.late).map((j) => j.no));
  const pushes = withIt.jobs.filter((j) => j.orderId !== myOrder && j.late && !lateBefore.has(j.no) && without.jobs.some((w) => w.no === j.no))
    .map((j) => ({ no: j.no, customer: j.customer, due: j.due, end: j.end }));
  return { ...base, ready, meets: due ? daysBetween(ready, due) >= 0 : null, start: saDay(new Date(start)), machines, yarn, pushes: pushes.slice(0, 10), pushCount: pushes.length,
    estimate: rateFor(ctx, code, p.run_rate_mpm, p.dept).source !== "measured", cannot: "" };
}
