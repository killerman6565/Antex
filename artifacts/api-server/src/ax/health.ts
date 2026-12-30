import { query } from "../lib/pg";
import { settings, settingNum } from "./util";
import { loadCtx } from "./engine";
import { span, uptimeReport } from "./reports";

// "Does it all add up": sums that must agree, worked out again from the records. Nothing here changes anything.
export type Finding = { key: string; title: string; how: string; ok: boolean; n: number; examples: { text: string; href: string }[] };
const SHOWN = 10;
const m = (x: number) => Math.round(Number(x) * 10) / 10;

export async function runHealth(lastBackupAt: string | null): Promise<Finding[]> {
  const st = await settings(); const tol = settingNum(st, "weightTolerancePct", 1.5);
  const out: Finding[] = [];
  const add = (key: string, title: string, how: string, bad: { text: string; href: string }[]) => out.push({ key, title, how, ok: !bad.length, n: bad.length, examples: bad.slice(0, SHOWN) });
  const one = async (key: string, title: string, how: string, sql: string, args: unknown[], say: (r: any) => { text: string; href: string }) => add(key, title, how, (await query(sql, args)).map(say));

  await one("packed", "Nothing is packed that was not made", "Packed metres on each order line against what its own jobs made, with " + tol + "% to spare.",
    `WITH made AS (SELECT line_id, sum(produced_m)::float AS m, array_agg(no) AS nos FROM ax_jobs WHERE kind = 'main' AND status <> 'cancelled' AND line_id IS NOT NULL GROUP BY line_id),
      packed AS (SELECT u.line_id, sum(u.metres)::float AS m FROM ax_units u JOIN made ON made.line_id = u.line_id WHERE u.kind = 'unit' AND u.status <> 'void' AND string_to_array(u.job_no, ', ') && made.nos GROUP BY u.line_id)
      SELECT o.id, o.no, l.line_no, l.product_code, made.m AS made, packed.m AS packed FROM packed JOIN made USING (line_id) JOIN ax_order_lines l ON l.id = packed.line_id JOIN ax_orders o ON o.id = l.order_id
      WHERE packed.m > made.m + greatest(0.5, made.m * $1::float / 100) ORDER BY o.id DESC`, [tol],
    (r) => ({ text: r.no + " line " + r.line_no + " (" + r.product_code + "): " + m(r.packed) + " m packed, " + m(r.made) + " m made", href: "/orders/" + r.id }));

  await one("lines", "Each order line matches its jobs", "For lines where nothing has started: the metres on the line against the metres on its jobs.",
    `SELECT o.id, o.no, l.line_no, l.product_code, l.qty::float AS qty, s.m FROM ax_order_lines l JOIN ax_orders o ON o.id = l.order_id
      JOIN (SELECT line_id, sum(metres)::float AS m, bool_and(status IN ('draft','queued','planned','ready')) AS unstarted FROM ax_jobs WHERE kind = 'main' AND status <> 'cancelled' AND line_id IS NOT NULL GROUP BY line_id) s ON s.line_id = l.id
      WHERE s.unstarted AND NOT l.cancelled AND l.closed_short_at IS NULL AND o.status <> 'cancelled' AND abs(s.m - l.qty) > 0.01 ORDER BY o.id DESC`, [],
    (r) => ({ text: r.no + " line " + r.line_no + " (" + r.product_code + "): " + m(r.qty) + " m ordered, " + m(r.m) + " m on jobs", href: "/orders/" + r.id }));

  await one("sent", "Delivery notes carry what was scanned", "For notes made by scanning: the metres of the packs against the lines on the note.",
    `SELECT d.id, d.no, u.m AS units, coalesce(x.m, 0) AS lines FROM ax_dispatches d
      JOIN (SELECT dispatch_id, sum(metres)::float AS m FROM ax_units WHERE status = 'dispatched' AND kind = 'unit' GROUP BY dispatch_id) u ON u.dispatch_id = d.id
      LEFT JOIN (SELECT dispatch_id, sum(qty) FILTER (WHERE unit = 'm')::float AS m FROM ax_dispatch_lines GROUP BY dispatch_id) x ON x.dispatch_id = d.id
      WHERE d.cancelled_at IS NULL AND abs(u.m - coalesce(x.m, 0)) > 0.1 ORDER BY d.id DESC`, [],
    (r) => ({ text: r.no + ": " + m(r.units) + " m scanned, " + m(r.lines) + " m on the note", href: "/dispatch/" + r.id }));

  await one("yarn", "Yarn on hand agrees with its history", "What each lot holds against everything received, issued, returned and counted on it.",
    `SELECT l.label, l.material_code, l.qty::float AS qty, coalesce(t.q, 0) AS ledger FROM ax_mat_lots l
      LEFT JOIN (SELECT lot_id, sum(qty)::float AS q FROM ax_mat_txns WHERE lot_id IS NOT NULL GROUP BY lot_id) t ON t.lot_id = l.id
      WHERE abs(l.qty - coalesce(t.q, 0)) > 0.01 ORDER BY l.id DESC`, [],
    (r) => ({ text: "Lot " + r.label + " (" + r.material_code + "): holds " + m(r.qty) + " kg, history says " + m(r.ledger) + " kg", href: "/materials/" + encodeURIComponent(r.material_code) }));

  const places = [
    ...(await query("SELECT warehouse, product_code, unit, round(sum(qty), 2)::float AS q FROM ax_stock_moves GROUP BY warehouse, product_code, unit HAVING round(sum(qty), 2) < 0 ORDER BY 1, 2"))
      .map((r: any) => ({ text: r.product_code + " at " + r.warehouse + " is " + m(r.q) + " " + r.unit + ": more has left than arrived", href: "/stock" })),
    ...(await query(`SELECT d.id, d.no, d.kind, abs(coalesce(v.q, 0)) AS moved, coalesce(x.q, 0) AS lines, d.cancelled_at IS NOT NULL AS cancelled FROM ax_dispatches d
        JOIN (SELECT dispatch_id, sum(qty)::float AS q FROM ax_stock_moves WHERE dispatch_id IS NOT NULL GROUP BY dispatch_id) v ON v.dispatch_id = d.id
        LEFT JOIN (SELECT dispatch_id, sum(qty)::float AS q FROM ax_dispatch_lines GROUP BY dispatch_id) x ON x.dispatch_id = d.id
        WHERE abs(abs(coalesce(v.q, 0)) - CASE WHEN d.cancelled_at IS NULL THEN coalesce(x.q, 0) ELSE 0 END) > 0.1 ORDER BY d.id DESC`))
      .map((r: any) => ({ text: r.no + ": " + m(r.moved) + " moved in stock, " + (r.cancelled ? "but the note was cancelled" : m(r.lines) + " on the note"), href: "/dispatch/" + r.id })),
  ];
  add("places", "Stock at the other places agrees with its notes", "No place below nothing, and each delivery note moved what it says.", places);

  await one("runs", "No machine is still running a finished job", "Runs left open on jobs that are done or cancelled.",
    "SELECT j.id, j.no, r.machine, j.status FROM ax_runs r JOIN ax_jobs j ON j.id = r.job_id WHERE r.ended_at IS NULL AND j.status IN ('done','cancelled') ORDER BY r.id DESC", [],
    (r) => ({ text: r.no + " is " + r.status + " but its run on " + r.machine + " is still open", href: "/planning/job/" + r.id }));

  // one head cannot run two jobs at once; and whatever is recorded, no machine can have run more than all of its time
  const up = await uptimeReport(await loadCtx(), span({}));
  const twice = (await query(`SELECT a.machine, x.no AS first, y.no AS second, y.id FROM ax_runs a JOIN ax_runs b ON b.machine = a.machine AND b.id > a.id AND b.job_id <> a.job_id AND a.lane < b.lane + b.heads AND b.lane < a.lane + a.heads
      AND least(coalesce(a.ended_at, now()), coalesce(b.ended_at, now())) - greatest(a.started_at, b.started_at) > interval '5 minutes'
      JOIN ax_jobs x ON x.id = a.job_id JOIN ax_jobs y ON y.id = b.job_id WHERE b.started_at > now() - interval '28 days' ORDER BY b.id DESC`))
    .map((r: any) => ({ text: r.machine + " ran " + r.first + " and " + r.second + " on the same head at the same time", href: "/planning/job/" + r.id }));
  add("uptime", "No machine ran more than all of its time", "One head running two jobs at once (last 28 days), or uptime over 100% (last 7 days).",
    [...up.machines.filter((x: any) => x.uptimePct > 100).map((x: any) => ({ text: x.machine + " shows " + x.uptimePct + "% uptime", href: "/reports/uptime" })), ...twice]);

  const hours = lastBackupAt ? (Date.now() - Date.parse(lastBackupAt)) / 3600e3 : null;
  add("backup", "There is a backup from the last day", "A copy of the data less than 26 hours old.",
    hours !== null && hours < 26 ? [] : [{ text: hours === null ? "There is no backup on the server yet" : "The last backup is " + Math.round(hours) + " hours old", href: "/masters/admin" }]);
  return out;
}

export async function saveHealth(findings: Finding[]) {
  const problems = findings.filter((f) => !f.ok).length;
  const [row] = await query("INSERT INTO ax_health_runs (problems, findings) VALUES ($1, $2) RETURNING at", [problems, JSON.stringify(findings)]);
  await query("DELETE FROM ax_health_runs WHERE id NOT IN (SELECT id FROM ax_health_runs ORDER BY id DESC LIMIT 30)");
  return { at: row.at as Date, problems, findings };
}
export const lastHealth = async () => (await query("SELECT at, problems, findings FROM ax_health_runs ORDER BY id DESC LIMIT 1"))[0] as { at: Date; problems: number; findings: Finding[] } | undefined;
