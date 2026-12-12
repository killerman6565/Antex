import { query } from "../lib/pg";
import { getConfig } from "../robot/index";
import { factoryMinuteRate } from "../finance/aftercost";
import type { Report } from "./types";
import { FROM_TO } from "./types";
import { isDay, saToday } from "../purchasing/util";

const r2 = (x: number) => Math.round(x * 100) / 100;
const dflt = (f: Record<string, string>, k: string, d: string) => (isDay(f[k]) ? f[k] : d);
const lineNames = async () => new Map(((await getConfig()).lines || []).map((l: any) => [String(l.id), String(l.name)]));
const weekOf = (day: string) => { const d = new Date(day + "T00:00:00Z"); const dow = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - dow); return d.toISOString().slice(0, 10); };
const ownerOf = (reason: string) => { const m = /\(([^()]+)\)\s*$/.exec(reason); return m ? m[1] : "Other"; };

export const INSIGHTS: Report[] = [
  {
    key: "late_reasons_pareto", title: "Late reasons Pareto", module: "jobs", group: "insight", perm: "jobs.view", description: "Why steps were late, most common first, with who the reason belongs to and the running share. The word in brackets at the end of a reason is its owner.",
    columns: [{ key: "reason", label: "Reason" }, { key: "owner", label: "Owner" }, { key: "count", label: "Times", type: "number", sum: true }, { key: "share", label: "Share", type: "pct" }, { key: "cumulative", label: "Running share", type: "pct" }],
    filters: [...FROM_TO], defaultSort: { key: "count", dir: "desc" },
    async run(f) {
      const from = dflt(f, "from", "0000-01-01"), to = dflt(f, "to", "9999-12-31");
      const r = await query("SELECT d.late_reason, COALESCE(a.actual_date, '') AS actual FROM cp_step_details d JOIN orders o ON o.id::text = d.order_id LEFT JOIN critical_path_actuals_v2 a ON a.order_id = d.order_id AND a.step_key = d.step_key WHERE COALESCE(d.late_reason, '') <> ''");
      const rows = r.filter((x) => !x.actual || (x.actual >= from && x.actual <= to));
      const m = new Map<string, number>(); for (const x of rows) m.set(x.late_reason, (m.get(x.late_reason) || 0) + 1);
      const list = Array.from(m.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      let run = 0;
      return list.map(([reason, count]) => { run += count; return { reason, owner: ownerOf(reason), count, share: Math.round((count / rows.length) * 1000) / 10, cumulative: Math.round((run / rows.length) * 1000) / 10 }; });
    },
  },
  {
    key: "lost_time_tree", title: "Lost time by reason", module: "production", group: "insight", perm: "production.view", description: "Operator minutes lost, by week, line and reason, with the rand value at the Costing minute rate.",
    columns: [{ key: "week", label: "Week of", type: "date" }, { key: "line", label: "Line" }, { key: "reason", label: "Reason" }, { key: "minutes", label: "Operator minutes", type: "number", sum: true }, { key: "value", label: "Value", type: "money", sum: true }],
    filters: [...FROM_TO, { key: "line", label: "Line", type: "text" }], defaultSort: { key: "minutes", dir: "desc" },
    async run(f) {
      const names = await lineNames(), rate = await factoryMinuteRate();
      const rows = await query("SELECT l.day, l.line_id, e.key AS reason, e.value::numeric AS minutes FROM robot_losses l, jsonb_each_text(l.lost) e WHERE l.day >= $1 AND l.day <= $2 AND e.value::numeric > 0", [dflt(f, "from", "0000-01-01"), dflt(f, "to", "9999-12-31")]);
      const g = new Map<string, any>();
      for (const r of rows) { const line = names.get(r.line_id) || r.line_id; if (f.line && !line.toLowerCase().includes(f.line.toLowerCase())) continue; const k = weekOf(r.day) + "|" + line + "|" + r.reason; const x = g.get(k) || { week: weekOf(r.day), line, reason: r.reason, minutes: 0, value: 0 }; x.minutes += Number(r.minutes); x.value = r2(x.minutes * rate); g.set(k, x); }
      return Array.from(g.values());
    },
  },
  {
    key: "efficiency_by_line", title: "Efficiency by line", module: "production", group: "insight", perm: "production.view", description: "Per line: units, minutes earned, minutes at work, and efficiency both ways. Gross is earned over present; on standard leaves out time lost for reasons outside the line's control.",
    columns: [{ key: "line", label: "Line" }, { key: "days", label: "Days", type: "number", sum: true }, { key: "units", label: "Units", type: "number", sum: true }, { key: "earned", label: "Earned min", type: "number", sum: true }, { key: "present", label: "Present min", type: "number", sum: true }, { key: "offStd", label: "Off standard min", type: "number", sum: true }, { key: "gross", label: "Gross %", type: "pct" }, { key: "onStd", label: "On standard %", type: "pct" }],
    filters: [...FROM_TO], defaultSort: { key: "line", dir: "asc" },
    async run(f) {
      const names = await lineNames();
      const rows = await query("SELECT line_id, COUNT(*)::int AS days, COALESCE(SUM(total),0)::int AS units, COALESCE(SUM(earned_minutes),0) AS earned, COALESCE(SUM(present_minutes),0) AS present, COALESCE(SUM(off_standard_minutes),0) AS off FROM robot_dash_daily WHERE line_id <> '_factory' AND total > 0 AND day >= $1 AND day <= $2 GROUP BY line_id ORDER BY line_id", [dflt(f, "from", "0000-01-01"), dflt(f, "to", "9999-12-31")]);
      return rows.map((r) => { const e = Number(r.earned), p = Number(r.present), o = Number(r.off); return { line: names.get(r.line_id) || r.line_id, days: r.days, units: r.units, earned: Math.round(e), present: Math.round(p), offStd: Math.round(o), gross: p > 0 ? Math.round((e / p) * 1000) / 10 : null, onStd: p - o > 0 ? Math.round((e / (p - o)) * 1000) / 10 : null }; });
    },
  },
  {
    key: "efficiency_by_job", title: "Efficiency by style and job", module: "production", group: "insight", perm: "production.view", description: "Efficiency for each job the line-days were put onto: units, earned and present minutes and the two efficiencies. A line-day not tied to a job is not here.",
    columns: [{ key: "job", label: "Job" }, { key: "style", label: "Style" }, { key: "customer", label: "Customer" }, { key: "days", label: "Line-days", type: "number", sum: true }, { key: "units", label: "Units", type: "number", sum: true }, { key: "earned", label: "Earned min", type: "number", sum: true }, { key: "present", label: "Present min", type: "number", sum: true }, { key: "gross", label: "Gross %", type: "pct" }, { key: "onStd", label: "On standard %", type: "pct" }],
    filters: [...FROM_TO], defaultSort: { key: "job", dir: "asc" },
    async run(f) {
      const rows = await query("SELECT r.order_no, r.style, r.customer, COUNT(*)::int AS days, COALESCE(SUM(d.total),0)::int AS units, COALESCE(SUM(d.earned_minutes),0) AS earned, COALESCE(SUM(d.present_minutes),0) AS present, COALESCE(SUM(d.off_standard_minutes),0) AS off FROM robot_run r JOIN robot_dash_daily d ON d.day = r.day AND d.line_id = r.line_id WHERE r.order_id <> '' AND d.total > 0 AND r.day >= $1 AND r.day <= $2 GROUP BY r.order_no, r.style, r.customer ORDER BY r.order_no", [dflt(f, "from", "0000-01-01"), dflt(f, "to", "9999-12-31")]);
      return rows.map((r) => { const e = Number(r.earned), p = Number(r.present), o = Number(r.off); return { job: r.order_no, style: r.style, customer: r.customer, days: r.days, units: r.units, earned: Math.round(e), present: Math.round(p), gross: p > 0 ? Math.round((e / p) * 1000) / 10 : null, onStd: p - o > 0 ? Math.round((e / (p - o)) * 1000) / 10 : null }; });
    },
  },
  {
    key: "smv_check", title: "SMV check", module: "production", group: "insight", perm: "production.view", description: "For each garment: the standard minutes it is set at, and the minutes it actually took per unit when the line was at work (present minutes over units). A big gap means the SMV or the floor needs a look.",
    columns: [{ key: "garment", label: "Garment" }, { key: "smv", label: "Standard SMV", type: "number" }, { key: "units", label: "Units", type: "number", sum: true }, { key: "implied", label: "Actual min per unit", type: "number" }, { key: "gapPct", label: "Over standard", type: "pct" }],
    filters: [...FROM_TO], defaultSort: { key: "gapPct", dir: "desc" },
    async run(f) {
      const rows = await query("SELECT garment, AVG(smv) AS smv, COALESCE(SUM(total),0)::int AS units, COALESCE(SUM(present_minutes),0) AS present FROM robot_dash_daily WHERE line_id <> '_factory' AND total > 0 AND garment <> '' AND smv > 0 AND day >= $1 AND day <= $2 GROUP BY garment ORDER BY garment", [dflt(f, "from", "0000-01-01"), dflt(f, "to", "9999-12-31")]);
      return rows.map((r) => { const smv = Number(r.smv), imp = r.units > 0 ? Number(r.present) / r.units : null; return { garment: r.garment, smv: r2(smv), units: r.units, implied: imp === null ? null : r2(imp), gapPct: imp === null || smv <= 0 ? null : Math.round(((imp - smv) / smv) * 1000) / 10 }; });
    },
  },
  {
    key: "changeover_loss", title: "Changeover loss", module: "production", group: "insight", perm: "production.view", description: "Every style change on a line and the minutes it cost.",
    columns: [{ key: "day", label: "Day", type: "date" }, { key: "line", label: "Line" }, { key: "from", label: "From job" }, { key: "to", label: "To job" }, { key: "minutes", label: "Minutes lost", type: "number", sum: true }, { key: "reason", label: "Reason" }, { key: "note", label: "Note" }],
    filters: [...FROM_TO], defaultSort: { key: "minutes", dir: "desc" },
    async run(f) {
      const names = await lineNames();
      const rows = await query("SELECT c.day, c.line_id, jf.order_no AS from_no, jt.order_no AS to_no, c.minutes_lost, rc.name AS reason, c.note FROM line_changes c LEFT JOIN orders jf ON jf.id::text = c.from_order_id LEFT JOIN orders jt ON jt.id::text = c.to_order_id LEFT JOIN reason_codes rc ON rc.id = c.reason_id WHERE c.day >= $1 AND c.day <= $2 ORDER BY c.day DESC", [dflt(f, "from", "0000-01-01"), dflt(f, "to", "9999-12-31")]);
      return rows.map((r) => ({ day: r.day, line: names.get(r.line_id) || r.line_id, from: r.from_no || "", to: r.to_no || "", minutes: Number(r.minutes_lost || 0), reason: r.reason || "", note: r.note }));
    },
  },
  {
    key: "wip_ageing", title: "Work in progress ageing", module: "production", group: "insight", perm: "production.view", description: "Bundles that went on a line and have not come off, by how long they have been there.",
    columns: [{ key: "job", label: "Job" }, { key: "bundle", label: "Bundle", type: "number" }, { key: "size", label: "Size" }, { key: "qty", label: "Units", type: "number", sum: true }, { key: "onLine", label: "Went on line" }, { key: "hours", label: "Hours on line", type: "number" }, { key: "band", label: "Age" }],
    filters: [], defaultSort: { key: "hours", dir: "desc" },
    async run() {
      const rows = await query("SELECT r.order_no, b.no, b.size, b.qty, b.on_line, EXTRACT(EPOCH FROM (now() - b.on_line::timestamptz)) / 3600 AS hours FROM bundles b JOIN bundle_runs r ON r.id = b.run_id WHERE b.on_line <> '' AND b.off_line = '' ORDER BY hours DESC");
      return rows.map((r) => { const h = Math.round(Number(r.hours) * 10) / 10; return { job: r.order_no, bundle: r.no, size: r.size, qty: r.qty, onLine: String(r.on_line).slice(0, 16).replace("T", " "), hours: h, band: h < 24 ? "under a day" : h < 72 ? "1 to 3 days" : h < 168 ? "3 to 7 days" : "over a week" }; });
    },
  },
  {
    key: "fabric_utilisation", title: "Fabric utilisation by cut sheet", module: "cutting", group: "insight", perm: "cutting.view", description: "Per cut sheet: metres laid, units cut, metres per unit against what the bill of materials allows, and the utilisation.",
    columns: [{ key: "cutNo", label: "Cut sheet" }, { key: "job", label: "Job" }, { key: "style", label: "Style" }, { key: "laid", label: "Metres laid", type: "number", sum: true }, { key: "units", label: "Units cut", type: "number", sum: true }, { key: "perUnit", label: "m per unit", type: "number" }, { key: "allowed", label: "BOM m per unit", type: "number" }, { key: "utilisation", label: "Utilisation", type: "pct" }],
    filters: [], defaultSort: { key: "utilisation", dir: "asc" },
    async run() {
      const rows = await query(`SELECT cs.cut_no, o.order_no, o.style_name, o.style_id, COALESCE(SUM(l.metres_used),0) AS laid, COALESCE((SELECT SUM(u.cut) FROM cut_sheet_units u WHERE u.cut_sheet_id = cs.id),0)::int AS units
        FROM cut_sheets cs JOIN orders o ON o.id = cs.order_id LEFT JOIN cut_lays l ON l.cut_sheet_id = cs.id WHERE cs.order_id IS NOT NULL GROUP BY cs.id, o.id HAVING COALESCE(SUM(l.metres_used),0) > 0 ORDER BY cs.id`);
      const out: any[] = [];
      for (const r of rows) {
        const bom = r.style_id ? await query("SELECT COALESCE(SUM(l.consumption * (1 + COALESCE(l.wastage_pct,0)/100)),0) AS m FROM style_bom_lines l WHERE l.kind = 'fabric' AND l.bom_id = (SELECT id FROM style_boms WHERE style_id = $1 ORDER BY (status = 'approved') DESC, version DESC, id DESC LIMIT 1)", [r.style_id]) : [{ m: 0 }];
        const per = r.units > 0 ? Number(r.laid) / r.units : null, allowed = Number(bom[0].m) || null;
        out.push({ cutNo: r.cut_no, job: r.order_no, style: r.style_name, laid: r2(Number(r.laid)), units: r.units, perUnit: per === null ? null : Math.round(per * 1000) / 1000, allowed: allowed === null ? null : Math.round(allowed * 1000) / 1000, utilisation: per && allowed ? Math.round((allowed / per) * 1000) / 10 : null });
      }
      return out;
    },
  },
  {
    key: "recut_cost_by_reason", title: "Recut cost by reason", module: "cutting", group: "insight", perm: "cutting.view", description: "What recuts cost, by the reason given.",
    columns: [{ key: "reason", label: "Reason" }, { key: "recuts", label: "Recuts", type: "number", sum: true }, { key: "units", label: "Units", type: "number", sum: true }, { key: "fabricM", label: "Fabric (m)", type: "number", sum: true }, { key: "minutes", label: "Minutes", type: "number", sum: true }, { key: "cost", label: "Cost", type: "money", sum: true }],
    filters: [...FROM_TO], defaultSort: { key: "cost", dir: "desc" },
    async run(f) {
      const rows = await query("SELECT COALESCE(rc.name, r.reason_id) AS reason, COUNT(*)::int AS recuts, COALESCE(SUM(r.qty),0)::int AS units, COALESCE(SUM(r.fabric_m),0) AS fabric, COALESCE(SUM(r.minutes),0) AS minutes, COALESCE(SUM(r.cost),0) AS cost FROM recuts r LEFT JOIN reason_codes rc ON rc.id = r.reason_id WHERE r.at::date >= $1::date AND r.at::date <= $2::date GROUP BY 1 ORDER BY cost DESC", [dflt(f, "from", "2000-01-01"), dflt(f, "to", "2999-12-31")]);
      return rows.map((r) => ({ reason: r.reason, recuts: r.recuts, units: r.units, fabricM: r2(Number(r.fabric)), minutes: r2(Number(r.minutes)), cost: r2(Number(r.cost)) }));
    },
  },
  {
    key: "dhu_by_line", title: "DHU by line", module: "quality", group: "insight", perm: "quality.view", description: "Defects per hundred units examined, by line, from the end-of-shift quality entry.",
    columns: [{ key: "line", label: "Line" }, { key: "days", label: "Days", type: "number", sum: true }, { key: "checked", label: "Examined", type: "number", sum: true }, { key: "defects", label: "Defects", type: "number", sum: true }, { key: "dhu", label: "DHU", type: "number" }, { key: "rejected", label: "Rejected", type: "number", sum: true }],
    filters: [...FROM_TO], defaultSort: { key: "dhu", dir: "desc" },
    async run(f) {
      const names = await lineNames();
      const rows = await query("SELECT line_id, day, quality FROM robot_losses WHERE day >= $1 AND day <= $2 AND quality IS NOT NULL", [dflt(f, "from", "0000-01-01"), dflt(f, "to", "9999-12-31")]);
      const g = new Map<string, any>();
      for (const r of rows) { const q = r.quality || {}; const checked = Number(q.checked || 0); if (!checked) continue; const x = g.get(r.line_id) || { line: names.get(r.line_id) || r.line_id, days: 0, checked: 0, defects: 0, rejected: 0 }; x.days += 1; x.checked += checked; x.defects += Object.values(q.defects || {}).reduce((a: number, n: any) => a + Number(n || 0), 0); x.rejected += Number(q.rejected || 0); g.set(r.line_id, x); }
      return Array.from(g.values()).map((x) => ({ ...x, dhu: x.checked ? Math.round((x.defects / x.checked) * 1000) / 10 : null }));
    },
  },
  {
    key: "cost_of_poor_quality", title: "Cost of poor quality", module: "quality", group: "insight", perm: "quality.view", description: "What poor quality cost, by cause: recuts at their cost, rework at the minute rate, and the units scrapped (which have no unit value yet).",
    columns: [{ key: "cause", label: "Cause" }, { key: "units", label: "Units", type: "number", sum: true }, { key: "minutes", label: "Minutes", type: "number", sum: true }, { key: "cost", label: "Cost", type: "money", sum: true }], filters: [], defaultSort: { key: "cost", dir: "desc" },
    async run() {
      const rate = await factoryMinuteRate();
      const rec = await query("SELECT COALESCE(SUM(qty),0)::int AS u, COALESCE(SUM(minutes),0) AS m, COALESCE(SUM(cost),0) AS c FROM recuts");
      const rw = await query("SELECT COALESCE(SUM(qty) FILTER (WHERE disposition = 'repaired'),0)::int AS u, COALESCE(SUM(rework_minutes),0) AS m FROM bundle_rejects");
      const sc = await query("SELECT COALESCE(SUM(qty),0)::int AS u FROM bundle_rejects WHERE disposition = 'scrapped'");
      const dc = await query("SELECT COALESCE(SUM(qty),0)::int AS u FROM dc_rejects");
      return [{ cause: "Recuts", units: rec[0].u, minutes: r2(Number(rec[0].m)), cost: r2(Number(rec[0].c)) }, { cause: "Rework on repaired bundles", units: rw[0].u, minutes: r2(Number(rw[0].m)), cost: r2(Number(rw[0].m) * rate) }, { cause: "Scrapped units (no unit value yet)", units: sc[0].u, minutes: 0, cost: null }, { cause: "Rejected at the DC (no unit value yet)", units: dc[0].u, minutes: 0, cost: null }];
    },
  },
  {
    key: "downtime_by_machine", title: "Downtime by machine", module: "maintenance", group: "insight", perm: "maintenance.view", description: "Breakdowns and minutes down for each machine, worst first, with the most common problem.",
    columns: [{ key: "asset", label: "Machine" }, { key: "type", label: "Type" }, { key: "line", label: "Line" }, { key: "breakdowns", label: "Breakdowns", type: "number", sum: true }, { key: "minutes", label: "Minutes down", type: "number", sum: true }, { key: "top", label: "Most common problem" }],
    filters: [...FROM_TO], defaultSort: { key: "minutes", dir: "desc" },
    async run(f) {
      const names = await lineNames();
      const ref = (await query("SELECT data FROM ref_data WHERE key = 'machineTypes'"))[0]; const types = new Map<string, string>(((ref && Array.isArray(ref.data)) ? ref.data : []).map((t: any) => [String(t.id), String(t.name)]));
      const rows = await query(`SELECT m.asset_no, m.machine_type_id AS type_id, m.line_id, COUNT(b.id)::int AS n, COALESCE(SUM(b.minutes_down),0) AS minutes,
          (SELECT rc.name FROM breakdowns b2 JOIN reason_codes rc ON rc.id = b2.reason_id WHERE b2.machine_id = m.id GROUP BY rc.name ORDER BY COUNT(*) DESC, rc.name LIMIT 1) AS top
        FROM breakdowns b JOIN machines m ON m.id = b.machine_id WHERE b.reported_at::date >= $1::date AND b.reported_at::date <= $2::date GROUP BY m.id ORDER BY minutes DESC`, [dflt(f, "from", "2000-01-01"), dflt(f, "to", "2999-12-31")]);
      return rows.map((r) => ({ asset: r.asset_no, type: types.get(String(r.type_id)) || r.type_id, line: names.get(r.line_id) || r.line_id || "", breakdowns: r.n, minutes: Math.round(Number(r.minutes)), top: r.top || "" }));
    },
  },
  {
    key: "capacity_vs_load", title: "Capacity against load, 12 weeks", module: "production", group: "insight", perm: "production.view", description: "For each of the next 12 weeks: the sewing minutes the floor has been delivering (the average of the last four weeks of earned minutes) against the standard minutes still to make on open jobs due that week. Jobs already late are counted in the first week.",
    columns: [{ key: "week", label: "Week of", type: "date" }, { key: "jobs", label: "Jobs due", type: "number", sum: true }, { key: "load", label: "Load (std min)", type: "number", sum: true }, { key: "capacity", label: "Capacity (earned min)", type: "number", sum: true }, { key: "usedPct", label: "Load against capacity", type: "pct" }],
    filters: [], defaultSort: { key: "week", dir: "asc" },
    async run() {
      const today = saToday(), monday = weekOf(today);
      const d0 = new Date(monday + "T00:00:00Z"); d0.setUTCDate(d0.getUTCDate() - 28); const from = d0.toISOString().slice(0, 10);
      const cap = await query("SELECT COALESCE(SUM(earned_minutes),0) AS e FROM robot_dash_daily WHERE line_id <> '_factory' AND day >= $1 AND day < $2", [from, monday]);
      const weekly = Math.round(Number(cap[0].e) / 4);
      const jobs = await query(`SELECT o.id, o.delivery_date, o.ordered_quantity, o.dispatched_quantity, s.smv FROM orders o LEFT JOIN styles s ON s.id = o.style_id WHERE COALESCE(o.dispatched_date,'') = '' AND o.status NOT ILIKE '%cancel%' AND o.status NOT ILIKE '%dispatch%' AND o.delivery_date ~ '^\\d{4}-\\d{2}-\\d{2}$'`);
      const weeks: any[] = [];
      for (let i = 0; i < 12; i++) { const d = new Date(monday + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + i * 7); weeks.push({ week: d.toISOString().slice(0, 10), jobs: 0, load: 0, capacity: weekly, usedPct: null }); }
      for (const j of jobs) { const w = weekOf(j.delivery_date); const slot = weeks.find((x) => x.week === (w < monday ? monday : w)); if (!slot) continue; slot.jobs += 1; slot.load += Math.round(Math.max(0, j.ordered_quantity - j.dispatched_quantity) * (Number(j.smv) || 0)); }
      for (const w of weeks) w.usedPct = w.capacity > 0 ? Math.round((w.load / w.capacity) * 1000) / 10 : null;
      return weeks;
    },
  },
];
