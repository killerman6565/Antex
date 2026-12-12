import type { IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { saToday, text, fail } from "../purchasing/util";
import { roleName } from "./index";

// The three meeting boards, built from the data of the day before, in the order quality, cost, delivery, safety, people. Level 1 is the line (five minutes), level 2 the department (exceptions
// first, never thirty rows), level 3 the site. Each reads what already exists: nothing is typed in for a meeting.
const view = requirePerm("mgmt.view");
const safe = async <T,>(p: () => Promise<T>, d: T): Promise<T> => { try { return await p(); } catch (e: any) { console.error("[boards]", e.message); return d; } };
const r1 = (n: number) => Math.round(n * 10) / 10;

async function lineNames(): Promise<Record<string, string>> {
  const r = (await query("SELECT data FROM ref_data WHERE key = 'lines'"))[0]; const m: Record<string, string> = {};
  for (const l of r && Array.isArray(r.data) ? r.data : []) if (l && l.id) { m[String(l.id)] = String(l.name || l.id); if (l.robotLineId) m[String(l.robotLineId)] = String(l.name || l.id); }
  return m;
}
async function yesterdayOf(lineId: string) {
  return (await query("SELECT * FROM robot_dash_daily WHERE line_id = $1 AND day < $2 AND total > 0 ORDER BY day DESC LIMIT 1", [lineId, saToday()]))[0] || null;
}
const effOf = (d: any) => { const pres = Number(d.present_minutes), off = Number(d.off_standard_minutes); return pres > 0 ? r1((Number(d.earned_minutes) / Math.max(1, pres - off)) * 100) : null; };

export function registerBoards(router: IRouter) {
  // ---- level 1: the line
  router.get("/boards/line/:lineId", view, async (req, res) => {
    try {
      const lineId = text(req.params.lineId, 60), today = saToday(); const names = await lineNames();
      const y = await yesterdayOf(lineId);
      const lossRow = y ? (await query("SELECT lost, quality FROM robot_losses WHERE day = $1 AND line_id = $2", [y.day, lineId]))[0] : null;
      const lost = lossRow && lossRow.lost && !Array.isArray(lossRow.lost) ? Object.entries(lossRow.lost as Record<string, number>).map(([reason, minutes]) => ({ reason, minutes: Number(minutes) })).sort((a, b) => b.minutes - a.minutes) : [];
      const q = lossRow && lossRow.quality ? lossRow.quality : {};
      const target = (await query("SELECT target, garment FROM robot_targets WHERE day = $1 AND line_id = $2", [today, lineId]))[0];
      const ops = (await query("SELECT data FROM ref_data WHERE key = 'operators'"))[0]; const mine = (ops && Array.isArray(ops.data) ? ops.data : []).filter((o: any) => o && o.active !== false && String(o.homeLineId) === lineId);
      const att = await query("SELECT operator_id, status, reason FROM robot_attendance WHERE day = $1 AND status IN ('absent','leave','late')", [today]);
      const attBy = new Map(att.map((a: any) => [a.operator_id, a]));
      const absent = mine.filter((o: any) => attBy.has(o.id)).map((o: any) => ({ name: o.name, status: (attBy.get(o.id) as any).status, reason: (attBy.get(o.id) as any).reason }));
      const { changeoverReadiness } = await import("../robot/flow"); const { getConfig, pool } = await import("../robot/index");
      const next = await safe(async () => (await changeoverReadiness(pool, () => getConfig(), 3)).changes.find((c: any) => c.lineId === lineId) || null, null);
      const calls = await query("SELECT c.id, t.label, c.note, c.status, floor(extract(epoch from (now() - c.raised_at))/60)::int AS age FROM calls c JOIN call_types t ON t.key = c.type WHERE c.status <> 'done' AND c.line_id = $1 ORDER BY c.raised_at", [lineId]);
      const actions = await query("SELECT id, title, owner, due, level FROM improvements WHERE status NOT IN ('done','dropped','adopted') AND (line_id = $1 OR line_id = '') AND kind <> 'idea' ORDER BY due = '', due LIMIT 12", [lineId]);
      res.json({
        lineId, lineName: names[lineId] || lineId, today, yesterday: y ? y.day : null,
        quality: { checked: Number(q.checked || 0), rejected: Number(q.rejected || 0), reworked: Number(q.reworked || 0), rejectPct: q.checked ? r1((Number(q.rejected) / Math.max(1, Number(y && Number(y.total) > 0 ? y.total : q.checked))) * 100) : null, topDefect: q.defects ? Object.entries(q.defects as Record<string, number>).sort((a, b) => Number(b[1]) - Number(a[1]))[0] || null : null },
        cost: y ? { efficiencyOnStandard: effOf(y), plannedEfficiency: null, lostMinutes: lost.reduce((a, l) => a + l.minutes, 0), topLoss: lost[0] || null, lost: lost.slice(0, 4) } : null,
        delivery: y ? { units: Number(y.total), targetUnits: Math.round(Number(y.hourly_target) * Number(y.slots)), hoursScored: Number(y.slots_filled), order: y.order_no } : null,
        today_: { target: target ? Number(target.target) : null, garment: target ? target.garment : "" },
        people: { crew: mine.length, absent },
        nextChange: next,
        calls: calls.map((c: any) => ({ id: Number(c.id), label: c.label, note: c.note, status: c.status, ageMinutes: c.age })),
        actions: actions.map((a: any) => ({ id: Number(a.id), title: a.title, owner: a.owner, due: a.due, level: a.level })),
      });
    } catch (e) { fail(res, e); }
  });

  // ---- level 2: the floor, exceptions first
  router.get("/boards/floor", view, async (_req, res) => {
    try {
      const today = saToday(); const names = await lineNames();
      const lines = (await query("SELECT DISTINCT ON (line_id) * FROM robot_dash_daily WHERE line_id <> '_factory' AND day < $1 AND total > 0 AND day >= to_char(current_date - 10, 'YYYY-MM-DD') ORDER BY line_id, day DESC", [today]));
      const refl = (await query("SELECT data FROM ref_data WHERE key = 'lines'"))[0]; const plan: Record<string, number> = {};
      for (const l of refl && Array.isArray(refl.data) ? refl.data : []) if (l && l.robotLineId) plan[String(l.robotLineId)] = Number(l.efficiency) || 65;
      const behind = lines.map((d: any) => ({ lineId: d.line_id, name: names[d.line_id] || d.line_id, day: d.day, efficiency: effOf(d), planned: plan[d.line_id] || 65, units: Number(d.total), target: Math.round(Number(d.hourly_target) * Number(d.slots)) }))
        .filter((d) => d.efficiency !== null && d.efficiency < d.planned - 5).sort((a, b) => (a.efficiency as number) - (b.efficiency as number)).slice(0, 8);
      const { flowByLine } = await import("../robot/flow"); const { pool } = await import("../robot/index");
      const flow = await safe(async () => { const f = await flowByLine(pool); const pace = (await query("SELECT line_id, round(avg(total))::int AS daily FROM robot_dash_daily WHERE line_id <> '_factory' AND total > 0 AND day >= to_char(current_date - 10, 'YYYY-MM-DD') GROUP BY line_id")); return pace.filter((p: any) => f.lines[p.line_id] && f.lines[p.line_id].waiting < Number(p.daily)).map((p: any) => ({ lineId: p.line_id, name: names[p.line_id] || p.line_id, waiting: f.lines[p.line_id].waiting, dailyUnits: Number(p.daily) })); }, [] as any[]);
      const shortages = await safe(async () => (await query("SELECT o.id, o.order_no, c.type, c.note FROM calls c JOIN orders o ON o.id = c.order_id WHERE c.status <> 'done' AND c.type IN ('short_trims','materials_late') ORDER BY c.raised_at LIMIT 10")).map((r: any) => ({ orderId: Number(r.id), orderNo: r.order_no, what: r.type === "short_trims" ? "Short of trims" : "Materials not arrived", note: r.note })), [] as any[]);
      const breakdowns = await safe(async () => (await query("SELECT b.br_no, m.asset_no, m.type_name, m.line_id, floor(extract(epoch from (now() - b.reported_at))/60)::int AS age FROM breakdowns b JOIN machines m ON m.id = b.machine_id WHERE b.status = 'open' ORDER BY b.reported_at")).map((r: any) => ({ brNo: r.br_no, asset: r.asset_no, type: r.type_name, line: names[r.line_id] || r.line_id, ageMinutes: r.age })), [] as any[]);
      const serviceDue = await safe(async () => Number((await query("SELECT count(*)::int AS n FROM service_schedule s JOIN machines m ON (s.machine_id = m.id OR (s.machine_id = '' AND s.machine_type_id = m.machine_type_id)) WHERE s.active AND m.status IN ('in_service','in_repair') AND COALESCE((SELECT max(v.done_at) FROM services v WHERE v.machine_id = m.id AND v.schedule_id = s.id), COALESCE(m.purchased_at, m.created_at::date)) + s.interval_days < current_date"))[0].n), 0);
      const holds = await safe(async () => ({ failedAudits: Number((await query("SELECT count(*)::int AS n FROM (SELECT DISTINCT ON (order_id) result FROM aql_audits ORDER BY order_id, at DESC) a WHERE result = 'fail'"))[0].n), openNcs: Number((await query("SELECT count(*)::int AS n FROM quality_actions WHERE status NOT IN ('closed','Closed','done')"))[0].n) }), { failedAudits: 0, openNcs: 0 });
      const lateSteps = await safe(async () => { const { schedules } = await import("../om/cpSync"); const by = new Map<string, number>(); for (const s of (await schedules()).filter((r: any) => !r.actualDate && r.daysOverdue > 0)) by.set(s.ownerRole || "unassigned", (by.get(s.ownerRole || "unassigned") || 0) + 1); return Array.from(by.entries()).map(([role, n]) => ({ role, label: role === "unassigned" ? "Not assigned" : roleName(role), steps: n })).sort((a, b) => b.steps - a.steps); }, [] as any[]);
      const actions = await query("SELECT id, title, owner, due, level, kind FROM improvements WHERE status NOT IN ('done','dropped','adopted') AND level >= 2 AND kind <> 'idea' ORDER BY due = '', due LIMIT 15");
      const calls = await query("SELECT count(*)::int AS open, count(*) FILTER (WHERE c.status = 'raised' AND c.raised_at < now() - (t.ack_minutes || ' minutes')::interval)::int AS late FROM calls c JOIN call_types t ON t.key = c.type WHERE c.status <> 'done'");
      res.json({ today, behind, shortOfCutWork: flow, shortages, breakdowns, servicesOverdue: serviceDue, qualityHolds: holds, lateSteps, openCalls: Number(calls[0].open), unansweredCalls: Number(calls[0].late), actions: actions.map((a: any) => ({ id: Number(a.id), title: a.title, owner: a.owner, due: a.due, level: a.level, kind: a.kind })) });
    } catch (e) { fail(res, e); }
  });

  // ---- level 3: the site
  router.get("/boards/site", view, async (_req, res) => {
    try {
      const { healthCheck } = await import("../mgmt/health"); const { jobsAtRiskData } = await import("../om/prediction");
      const [h, risk] = await Promise.all([healthCheck(), jobsAtRiskData(3)]); const area = (k: string): any => h.areas.find((a: any) => a.key === k);
      const pick = (a: any) => (a ? { headline: a.headline, rag: a.rag } : null);
      const metric = (k: string, m: string) => { const a = area(k); const x = a && a.metrics.find((y: any) => y.key === m); return x ? { value: x.value, rag: x.rag, trend: a.trend } : null; };
      const calls = await query("SELECT t.label, t.for_role, count(*)::int AS n FROM calls c JOIN call_types t ON t.key = c.type WHERE c.status <> 'done' AND c.raised_at < now() - (t.resolve_minutes || ' minutes')::interval GROUP BY 1,2 ORDER BY n DESC LIMIT 3");
      const repeat = await safe(async () => (await query("SELECT m.asset_no, m.type_name, count(*)::int AS n FROM breakdowns b JOIN machines m ON m.id = b.machine_id WHERE b.reported_at >= now() - interval '30 days' GROUP BY 1,2 HAVING count(*) >= 3 ORDER BY n DESC LIMIT 3")), [] as any[]);
      const problems: { what: string; owner: string; link: string }[] = [];
      for (const [cause, n] of Object.entries(risk.byCause as Record<string, number>).sort((a, b) => Number(b[1]) - Number(a[1])).slice(0, 3)) problems.push({ what: n + " jobs predicted late: " + cause, owner: cause === "fabric" ? "Buyer" : cause === "trims" ? "Trims store" : cause === "capacity" ? "Planner" : cause === "rate" ? "Line supervisors" : "Quality", link: "/mgmt/risk" });
      for (const c of calls) problems.push({ what: c.n + " calls open past their limit: " + c.label, owner: roleName(c.for_role), link: "/calls" });
      for (const m of repeat) problems.push({ what: m.asset_no + " (" + m.type_name + ") broke down " + m.n + " times this month", owner: "Mechanic", link: "/maintenance/care" });
      const ccc = await safe(async () => { const { cashCycle } = await import("../sop/index"); const m = (await cashCycle(1)).months[0]; return m ? { cycleDays: m.cycleDays, daysToGetPaid: m.daysToGetPaid, daysOfStock: m.daysOfStock, daysToPay: m.daysToPay } : null; }, null as any);
      const safety = await safe(async () => { const d = (await query("SELECT max(occurred_on) AS d FROM incidents WHERE kind = 'incident' AND severity <> 'none'"))[0].d; return { daysSinceLastIncident: d ? Math.max(0, Math.round((new Date(saToday()).getTime() - new Date(d).getTime()) / 864e5)) : null }; }, null);
      res.json({ safety, cashCycle: ccc, asOf: h.asOf, onTimeInFull: metric("sales", "otif_pct"), jobsAtRisk: { late: risk.late, atRisk: risk.atRisk }, efficiency: metric("production", "efficiency_on_standard_pct"), quality: pick(area("quality")),
        stock: pick(area("materials")), receivables: pick(area("finance")), counts: h.counts, topProblems: problems.slice(0, 3) });
    } catch (e) { fail(res, e); }
  });

  // ---- one waste view, in rand, from figures the system already has
  router.get("/waste", view, async (_req, res) => {
    try {
      const rate = await safe(async () => { const s = (await query("SELECT data FROM costing_settings WHERE key = 'factory'"))[0]; if (!s) return 0; const d = await (await import("../costing/index")).effectiveFactory(s.data); const { minuteRate } = await import("@workspace/production-calc"); return Number(minuteRate ? (minuteRate as any)(d) : 0) || 0; }, 0);
      const days = 30;
      const lostMin = Number((await query("SELECT COALESCE(sum((v.value)::numeric),0) AS m FROM robot_losses l, jsonb_each_text(l.lost) v WHERE l.day >= to_char(current_date - $1::int, 'YYYY-MM-DD') AND jsonb_typeof(l.lost) = 'object'", [days]))[0].m);
      const waiting = Number((await query("SELECT COALESCE(sum((v.value)::numeric),0) AS m FROM robot_losses l, jsonb_each_text(l.lost) v WHERE l.day >= to_char(current_date - $1::int, 'YYYY-MM-DD') AND jsonb_typeof(l.lost) = 'object' AND v.key ~* 'wait'", [days]))[0].m);
      const rej = (await query("SELECT COALESCE(sum((quality->>'rejected')::int),0)::int AS r, COALESCE(sum((quality->>'reworked')::int),0)::int AS w FROM robot_losses WHERE day >= to_char(current_date - $1::int, 'YYYY-MM-DD')", [days]))[0];
      const unitCost = Number((await query("SELECT COALESCE(avg(cost_price) FILTER (WHERE cost_price > 0),0) AS c FROM order_units"))[0].c);
      const ahead = await safe(async () => Number((await query("SELECT COALESCE(sum(value),0) AS v FROM stock_txns WHERE kind = 'FG_IN'"))[0].v) - Number((await query("SELECT COALESCE(sum(-value),0) AS v FROM stock_txns WHERE kind IN ('FG_OUT','SHIP')"))[0].v), 0);
      const stockValue = await safe(async () => Number((await query("SELECT COALESCE(sum(value),0) AS v FROM stock_txns"))[0].v), 0);
      const cogs = Number((await query("SELECT COALESCE(sum(subtotal),0) AS v FROM invoices WHERE direction = 'out' AND kind = 'customer' AND status NOT IN ('void','draft') AND date >= current_date - 90"))[0].v);
      const dio = cogs > 0 ? Math.round((stockValue / (cogs / 90))) : null;
      const handover = await safe(async () => { const { timelines, handoversOf } = await import("../om/thread"); const jobs = await query("SELECT id FROM orders WHERE COALESCE(dispatched_date,'') <> '' ORDER BY id DESC LIMIT 100"); const tl = await timelines(jobs.map((j: any) => Number(j.id))); const v: number[] = []; for (const j of jobs) for (const h of handoversOf(tl.get(Number(j.id)) || [])) if (h.days !== null) v.push(h.days); return v.length ? r1(v.reduce((a, b) => a + b, 0) / v.length) : null; }, null);
      const row = (label: string, rand: number | null, basis: string) => ({ label, rand: rand === null ? null : Math.round(rand), basis });
      res.json({ days, minuteRate: rate, rows: [
        row("Waiting for work", waiting * rate, Math.round(waiting) + " minutes waiting at the minute rate"),
        row("All lost time", lostMin * rate, Math.round(lostMin) + " minutes lost at the minute rate"),
        row("Rejects and rework", (rej.r + rej.w * 0.3) * unitCost, rej.r + " units rejected and " + rej.w + " reworked at an average cost of R " + Math.round(unitCost)),
        row("Finished goods made ahead of orders", ahead > 0 ? ahead : 0, "Value of finished goods received less shipped"),
        row("Inventory days", null, dio === null ? "No invoiced sales to compare with" : stockValue.toFixed(0) + " in stock is " + dio + " days of sales"),
        row("Waiting between departments", null, handover === null ? "No finished jobs with both ends recorded" : "On average " + handover + " days across the handovers"),
      ] });
    } catch (e) { fail(res, e); }
  });
}
