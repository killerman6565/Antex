import { Router, type IRouter } from "express";
import type { Pool } from "pg";
import { requireAdmin } from "../lib/authorization";
import { DEMO_MODE } from "../lib/demo";
import { withTx } from "../lib/pg";

// Bundles: a cut order is split into numbered bundles by size (bundles of 10 and a short last one per size), each with a ticket that
// is scanned when it goes on the line and again when it comes off, with the perfects and rejects. The size by size reconciliation that
// used to be written on a "line finishing recon" sheet is worked out from those scans.
//
// This is part of the BMA demo (built from the bundle sheets of a clothing factory), not of the shared app.

export type BundleSize = { size: string; qty: number };
export type BundleDef = { no: number; size: string; qty: number };

/**
 * Splits each size into bundles of bundleSize, the last one of the size holding what is left, and numbers them 1, 2, 3 ... in the order
 * the sizes are given (the cutting room's order). 308 in bundles of 10 is thirty bundles of 10 and one of 8.
 */
export function makeBundles(sizes: BundleSize[], bundleSize: number): BundleDef[] {
  const out: BundleDef[] = [];
  let no = 1;
  for (const s of sizes) {
    let left = s.qty;
    while (left > 0) {
      const q = Math.min(bundleSize, left);
      out.push({ no: no++, size: s.size, qty: q });
      left -= q;
    }
  }
  return out;
}

let ready: Promise<void> | null = null;
export function initBundles(pool: Pool): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await pool.query(
        "CREATE TABLE IF NOT EXISTS bundle_runs (id SERIAL PRIMARY KEY, style TEXT NOT NULL, cut_sheet TEXT NOT NULL DEFAULT '', customer TEXT NOT NULL DEFAULT '', colour TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '', bundle_size INTEGER NOT NULL DEFAULT 10, sizes JSONB NOT NULL DEFAULT '[]'::jsonb, created_at TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL DEFAULT '', line_id TEXT NOT NULL DEFAULT '')",
      );
      // Runs made before a run could be tied to a line
      await pool.query("ALTER TABLE bundle_runs ADD COLUMN IF NOT EXISTS line_id TEXT NOT NULL DEFAULT ''");
      await pool.query(
        "CREATE TABLE IF NOT EXISTS bundles (run_id INTEGER NOT NULL, no INTEGER NOT NULL, size TEXT NOT NULL, qty INTEGER NOT NULL, on_line TEXT NOT NULL DEFAULT '', off_line TEXT NOT NULL DEFAULT '', perfects INTEGER NOT NULL DEFAULT 0, rejects INTEGER NOT NULL DEFAULT 0, sorter TEXT NOT NULL DEFAULT '', examiner TEXT NOT NULL DEFAULT '', packer TEXT NOT NULL DEFAULT '', PRIMARY KEY (run_id, no))",
      );
      await pool.query("ALTER TABLE bundles ADD COLUMN IF NOT EXISTS reworks INTEGER NOT NULL DEFAULT 0");
    })();
    ready.catch(() => {
      ready = null;
    });
  }
  return ready;
}

const text = (v: unknown, n: number) => String(v === undefined || v === null ? "" : v).trim().slice(0, n);
const whole = (v: unknown, max: number): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= max && Math.floor(n) === n ? n : null;
};

const runOut = (r: any) => ({
  id: r.id,
  code: "R" + r.id,
  style: r.style,
  cutSheet: r.cut_sheet,
  customer: r.customer,
  colour: r.colour,
  orderNo: r.order_no,
  bundleSize: r.bundle_size,
  sizes: r.sizes || [],
  createdAt: r.created_at,
  createdBy: r.created_by,
  lineId: r.line_id || "",
});
const bundleOut = (b: any) => ({
  status: b.status || "active", splitOf: b.split_of ?? null, reissued: b.reissued || 0,
  no: b.no,
  size: b.size,
  qty: b.qty,
  onLine: b.on_line,
  offLine: b.off_line,
  perfects: b.perfects,
  rejects: b.rejects,
  reworks: b.reworks || 0,
  sorter: b.sorter,
  examiner: b.examiner,
  packer: b.packer,
});

export function bundlesRouter(pool: Pool): IRouter {
  const r: IRouter = Router();

  r.use(async (_req, _res, next) => {
    try {
      await initBundles(pool);
      next();
    } catch (e) {
      next(e);
    }
  });

  // All runs, newest first, with how far each has got.
  r.get("/", async (_req, res) => {
    if (DEMO_MODE) await seedDemoBundles(pool).catch((e: any) => console.error("[bundles] demo run:", e.message));
    const q = await pool.query(
      "SELECT r.*, COUNT(b.no) AS bundles, COALESCE(SUM(b.qty),0) AS units, COUNT(NULLIF(b.on_line,'')) AS on_line, COUNT(NULLIF(b.off_line,'')) AS off_line, COALESCE(SUM(b.perfects),0) AS perfects, COALESCE(SUM(b.rejects),0) AS rejects, COALESCE(SUM(b.reworks),0) AS reworks FROM bundle_runs r LEFT JOIN bundles b ON b.run_id = r.id GROUP BY r.id ORDER BY r.id DESC",
    );
    res.json({
      runs: q.rows.map((x: any) => ({ ...runOut(x), bundles: Number(x.bundles), units: Number(x.units), onLine: Number(x.on_line), offLine: Number(x.off_line), perfects: Number(x.perfects), rejects: Number(x.rejects), reworks: Number(x.reworks || 0) })),
    });
  });

  r.post("/", async (req, res) => {
    const b = req.body || {};
    const style = text(b.style, 60);
    if (!style) {
      res.status(400).json({ message: "The style is required" });
      return;
    }
    const bundleSize = whole(b.bundleSize === undefined ? 10 : b.bundleSize, 500);
    if (!bundleSize || bundleSize < 1) {
      res.status(400).json({ message: "Bundle size must be a whole number from 1 to 500" });
      return;
    }
    const rawSizes: unknown[] = Array.isArray(b.sizes) ? b.sizes : [];
    const sizes: BundleSize[] = [];
    for (const s of rawSizes.slice(0, 30)) {
      const label = text((s as any)?.size, 12);
      const qty = whole((s as any)?.qty, 1000000);
      if (!label && !qty) continue;
      if (!label || !qty || qty < 1) {
        res.status(400).json({ message: "Every size needs a name and a quantity of at least 1" });
        return;
      }
      if (sizes.some((x) => x.size.toLowerCase() === label.toLowerCase())) {
        res.status(400).json({ message: "Size " + label + " is listed twice" });
        return;
      }
      sizes.push({ size: label, qty });
    }
    if (!sizes.length) {
      res.status(400).json({ message: "Add at least one size with a quantity" });
      return;
    }
    const defs = makeBundles(sizes, bundleSize);
    if (defs.length > 5000) {
      res.status(400).json({ message: "That is " + defs.length + " bundles. The most in one run is 5000: use a bigger bundle size or split the order" });
      return;
    }
    const ins = await pool.query(
      "INSERT INTO bundle_runs (style, cut_sheet, customer, colour, order_no, bundle_size, sizes, created_at, created_by, line_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",
      [style, text(b.cutSheet, 40), text(b.customer, 80), text(b.colour, 40), text(b.orderNo, 40), bundleSize, JSON.stringify(sizes), new Date().toISOString(), text(b.createdBy, 60), text(b.lineId, 40)],
    );
    const run = ins.rows[0];
    // One statement for all the bundles
    const values: any[] = [];
    const rows = defs.map((d, i) => {
      values.push(run.id, d.no, d.size, d.qty);
      return "($" + (i * 4 + 1) + ",$" + (i * 4 + 2) + ",$" + (i * 4 + 3) + ",$" + (i * 4 + 4) + ")";
    });
    await pool.query("INSERT INTO bundles (run_id, no, size, qty) VALUES " + rows.join(","), values);
    res.status(201).json({ run: runOut(run), bundles: defs.length });
  });

  // What came off the lines on one day (South African time): bundles, good units and rejects, and the good units for each hour. The End of
  // shift page offers these as its rejects and checked count, and the hourly scores page shows them as a cross-check. Needs `line`: the id of a
  // line, and `day`: yyyy-mm-dd. Only runs tied to that line count.
  r.get("/day", async (req, res) => {
    const line = text(req.query.line, 40);
    const day = text(req.query.day, 10);
    if (!line || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      res.status(400).json({ message: "A line and a day (yyyy-mm-dd) are required" });
      return;
    }
    const q = await pool.query(
      "SELECT x.run_id, x.qty, x.perfects, x.rejects, EXTRACT(HOUR FROM x.off_at)::int AS hr FROM (SELECT b.run_id, b.qty, b.perfects, b.rejects, CASE WHEN b.off_line <> '' THEN (b.off_line::timestamptz AT TIME ZONE 'Africa/Johannesburg') END AS off_at FROM bundles b JOIN bundle_runs r ON r.id = b.run_id WHERE r.line_id = $1) x WHERE x.off_at IS NOT NULL AND x.off_at::date = $2::date",
      [line, day],
    );
    const byHour: Record<string, number> = {};
    let perfects = 0;
    let rejects = 0;
    const runs = new Set<number>();
    for (const x of q.rows) {
      perfects += Number(x.perfects);
      rejects += Number(x.rejects);
      runs.add(x.run_id);
      byHour[String(x.hr)] = (byHour[String(x.hr)] || 0) + Number(x.perfects);
    }
    res.json({ bundles: q.rows.length, perfects, rejects, units: perfects + rejects, byHour, runs: Array.from(runs).map((id) => "R" + id) });
  });

  // Ties a run to a line (and corrects its order number) after it was made.
  r.put("/:id/link", async (req, res) => {
    const id = whole(req.params.id, 1e9);
    if (id === null) {
      res.status(400).json({ message: "Bad run" });
      return;
    }
    const b = req.body || {};
    const u = await pool.query("UPDATE bundle_runs SET line_id = $2, order_no = CASE WHEN $3::text IS NULL THEN order_no ELSE $3 END WHERE id = $1 RETURNING *", [id, text(b.lineId, 40), b.orderNo === undefined ? null : text(b.orderNo, 40)]);
    if (!u.rows.length) {
      res.status(404).json({ message: "That bundle run does not exist" });
      return;
    }
    res.json({ run: runOut(u.rows[0]) });
  });

  r.get("/:id", async (req, res) => {
    const id = whole(req.params.id, 1e9);
    if (id === null) {
      res.status(400).json({ message: "Bad run" });
      return;
    }
    const run = await pool.query("SELECT * FROM bundle_runs WHERE id = $1", [id]);
    if (!run.rows.length) {
      res.status(404).json({ message: "That bundle run does not exist" });
      return;
    }
    const bs = await pool.query("SELECT * FROM bundles WHERE run_id = $1 ORDER BY no", [id]);
    res.json({ run: runOut(run.rows[0]), bundles: bs.rows.map(bundleOut) });
  });

  // A scan: the bundle goes on the line, comes off it (with perfects and rejects), or the last scan is undone.
  r.post("/:id/scan", async (req, res) => {
    const id = whole(req.params.id, 1e9);
    const b = req.body || {};
    const no = whole(b.no, 100000);
    const event = String(b.event || "");
    if (id === null || no === null || !["on", "off", "undo"].includes(event)) {
      res.status(400).json({ message: "A bundle number and an event (on, off or undo) are required" });
      return;
    }
    const cur = await pool.query("SELECT * FROM bundles WHERE run_id = $1 AND no = $2", [id, no]);
    if (!cur.rows.length) {
      res.status(404).json({ message: "Bundle " + String(no).padStart(3, "0") + " is not in this run" });
      return;
    }
    const x = cur.rows[0];
    const now = new Date().toISOString();
    if (event === "on") {
      if (x.on_line) {
        res.json({ already: true, bundle: bundleOut(x) });
        return;
      }
      const u = await pool.query("UPDATE bundles SET on_line = $3 WHERE run_id = $1 AND no = $2 RETURNING *", [id, no, now]);
      res.json({ bundle: bundleOut(u.rows[0]) });
      return;
    }
    if (event === "undo") {
      // Takes back the latest step: off the line first, then on the line
      const sql = x.off_line
        ? "UPDATE bundles SET off_line = '', perfects = 0, rejects = 0, reworks = 0, sorter = '', examiner = '', packer = '' WHERE run_id = $1 AND no = $2 RETURNING *"
        : "UPDATE bundles SET on_line = '' WHERE run_id = $1 AND no = $2 RETURNING *";
      const u = await pool.query(sql, [id, no]);
      res.json({ bundle: bundleOut(u.rows[0]) });
      return;
    }
    // A bundle that is already off the line keeps what was logged (scanned perfects, rejects and reworks): a second scan, or a double tap, changes nothing.
    // To correct it, undo the scan first.
    if (x.off_line) {
      res.json({ already: true, bundle: bundleOut(x) });
      return;
    }
    // off the line: perfects and rejects must add up to the bundle's quantity
    const rejects = b.rejects === undefined || b.rejects === "" ? 0 : whole(b.rejects, x.qty);
    let perfects = b.perfects === undefined || b.perfects === "" ? null : whole(b.perfects, x.qty);
    if (rejects === null || (b.perfects !== undefined && b.perfects !== "" && perfects === null)) {
      res.status(400).json({ message: "Perfects and rejects must be whole numbers, no more than the " + x.qty + " in the bundle" });
      return;
    }
    if (perfects === null) perfects = x.qty - rejects;
    if (perfects + rejects !== x.qty) {
      res.status(400).json({ message: "Perfects (" + perfects + ") plus rejects (" + rejects + ") must make the " + x.qty + " in the bundle" });
      return;
    }
    // Rework is part of the perfects: the garments came off the line usable, but needed fixing first. It is counted so the need for rework is known, wherever it is done.
    const reworks = b.reworks === undefined || b.reworks === "" ? 0 : whole(b.reworks, x.qty);
    if (reworks === null || reworks > perfects) {
      res.status(400).json({ message: "Rework (" + reworks + ") cannot be more than the " + perfects + " garments that came off usable" });
      return;
    }
    const u = await pool.query(
      "UPDATE bundles SET off_line = $3, on_line = CASE WHEN on_line = '' THEN $3 ELSE on_line END, perfects = $4, rejects = $5, sorter = $6, examiner = $7, packer = $8, reworks = $9 WHERE run_id = $1 AND no = $2 AND off_line = '' RETURNING *",
      [id, no, now, perfects, rejects, text(b.sorter, 60), text(b.examiner, 60), text(b.packer, 60), reworks],
    );
    // Another scan got there first, between the read above and this write
    if (!u.rows.length) {
      const again = await pool.query("SELECT * FROM bundles WHERE run_id = $1 AND no = $2", [id, no]);
      res.json({ already: true, bundle: bundleOut(again.rows[0] || x) });
      return;
    }
    res.json({ bundle: bundleOut(u.rows[0]), skippedOnLine: !x.on_line });
  });

  // The other things that happen to a bundle: some of it is rejected (with the reason), it is split in two, it is lost, or its ticket is reissued. Each is logged as an event.
  r.post("/:id/:no/:verb", async (req, res) => {
    const id = whole(req.params.id, 1e9), no = whole(req.params.no, 100000), verb = String(req.params.verb);
    const b = req.body || {};
    if (id === null || no === null || !["reject", "split", "lost", "reissue"].includes(verb)) { res.status(400).json({ message: "A bundle and what happened to it (reject, split, lost or reissue) are required" }); return; }
    const cur = await pool.query("SELECT b.*, r.order_no, r.cut_sheet, r.line_id AS run_line FROM bundles b JOIN bundle_runs r ON r.id = b.run_id WHERE b.run_id = $1 AND b.no = $2", [id, no]);
    if (!cur.rows.length) { res.status(404).json({ message: "Bundle " + String(no).padStart(3, "0") + " is not in this run" }); return; }
    const x = cur.rows[0]; const by = text(b.by, 60) || "Demo user"; const note = text(b.note, 300);
    const ev = (kind: string, qty: number, extra: { toNo?: number; reason?: string } = {}) => pool.query("INSERT INTO bundle_events (run_id, no, kind, qty, to_no, reason, note, by_user) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [id, no, kind, qty, extra.toNo ?? null, extra.reason || "", note, by]);
    if (x.status === "lost" && verb !== "reissue") { res.status(400).json({ message: "This bundle is already marked lost" }); return; }
    if (verb === "reject") {
      const qty = whole(b.qty, x.qty); const reason = text(b.reason, 120);
      if (qty === null || qty < 1) { res.status(400).json({ message: "How many units are rejected? A whole number, 1 or more, no more than " + x.qty }); return; }
      if (!reason) { res.status(400).json({ message: "Say why they are rejected" }); return; }
      const ord = await pool.query("SELECT id FROM orders WHERE order_no = $1", [x.order_no]);
      // One transaction per run: the bundle is read again under a lock, so two taps one after the other see each others rejects.
      const done = await withTx(async (q): Promise<{ code: number; message: string; bundle?: any }> => {
        await q("SELECT pg_advisory_xact_lock(hashtext($1))", ["bundle_run|" + id]);
        const cb = (await q("SELECT * FROM bundles WHERE run_id = $1 AND no = $2 FOR UPDATE", [id, no]))[0];
        if (!cb) return { code: 404, message: "Bundle " + String(no).padStart(3, "0") + " is not in this run" };
        if (cb.status === "lost") return { code: 400, message: "This bundle is already marked lost" };
        if (qty > cb.qty - Number(cb.rejects)) return { code: 400, message: "Only " + Math.max(0, cb.qty - Number(cb.rejects)) + " of the " + cb.qty + " units in this bundle are not yet rejected" };
        await q("INSERT INTO bundle_rejects (run_id, bundle_no, order_id, cut_sheet, size, qty, reason, stage, operator, line_id, found_by, note) VALUES ($1,$2,$3,$4,$5,$6,$7,'bundle scan',$8,$9,$10,$11)", [id, no, ord.rows[0] ? ord.rows[0].id : null, x.cut_sheet, cb.size, qty, reason, text(b.operator, 60), x.run_line || "", by, note]);
        const rej = Number(cb.rejects) + qty;
        const u = await q("UPDATE bundles SET rejects = $3, perfects = CASE WHEN off_line <> '' THEN GREATEST(0, qty - $3) ELSE perfects END WHERE run_id = $1 AND no = $2 RETURNING *", [id, no, rej]);
        await q("INSERT INTO bundle_events (run_id, no, kind, qty, to_no, reason, note, by_user) VALUES ($1,$2,'reject',$3,NULL,$4,$5,$6)", [id, no, qty, reason, note, by]);
        return { code: 0, message: "", bundle: u[0] };
      });
      if (done.code) { res.status(done.code).json({ message: done.message }); return; }
      res.json({ bundle: bundleOut(done.bundle) }); return;
    }
    if (verb === "split") {
      const qty = whole(b.qty, x.qty - 1);
      if (qty === null || qty < 1 || qty >= x.qty) { res.status(400).json({ message: "Split off between 1 and " + (x.qty - 1) + " units into a new bundle" }); return; }
      if (x.off_line) { res.status(400).json({ message: "A bundle that is already off the line cannot be split" }); return; }
      // One transaction per run: the bundle is locked and read again, the quantity only drops when enough is left, and the next number is taken inside the same lock.
      const done = await withTx(async (q): Promise<{ code: number; message: string; bundles?: any[]; newNo?: number }> => {
        await q("SELECT pg_advisory_xact_lock(hashtext($1))", ["bundle_run|" + id]);
        const cb = (await q("SELECT * FROM bundles WHERE run_id = $1 AND no = $2 FOR UPDATE", [id, no]))[0];
        if (!cb) return { code: 404, message: "Bundle " + String(no).padStart(3, "0") + " is not in this run" };
        if (cb.status === "lost") return { code: 400, message: "This bundle is already marked lost" };
        if (cb.off_line) return { code: 400, message: "A bundle that is already off the line cannot be split" };
        const dropped = await q("UPDATE bundles SET qty = qty - $3 WHERE run_id = $1 AND no = $2 AND qty > $3 RETURNING qty", [id, no, qty]);
        if (!dropped.length) return { code: 400, message: "Split off between 1 and " + (cb.qty - 1) + " units into a new bundle" };
        const max = Number((await q("SELECT COALESCE(max(no),0) AS m FROM bundles WHERE run_id = $1", [id]))[0].m);
        await q("INSERT INTO bundles (run_id, no, size, qty, split_of) VALUES ($1,$2,$3,$4,$5)", [id, max + 1, cb.size, qty, no]);
        await q("INSERT INTO bundle_events (run_id, no, kind, qty, to_no, reason, note, by_user) VALUES ($1,$2,'split',$3,$4,'',$5,$6)", [id, no, qty, max + 1, note, by]);
        const bs = await q("SELECT * FROM bundles WHERE run_id = $1 AND no IN ($2,$3) ORDER BY no", [id, no, max + 1]);
        return { code: 0, message: "", bundles: bs, newNo: max + 1 };
      });
      if (done.code) { res.status(done.code).json({ message: done.message }); return; }
      res.json({ bundles: (done.bundles || []).map(bundleOut), newNo: done.newNo }); return;
    }
    if (verb === "lost") {
      if (!note) { res.status(400).json({ message: "Say where it was last seen" }); return; }
      const u = await pool.query("UPDATE bundles SET status = 'lost' WHERE run_id = $1 AND no = $2 RETURNING *", [id, no]);
      await ev("lost", x.qty); res.json({ bundle: bundleOut(u.rows[0]) }); return;
    }
    const u = await pool.query("UPDATE bundles SET reissued = reissued + 1, status = 'active' WHERE run_id = $1 AND no = $2 RETURNING *", [id, no]);
    await ev("reissue", x.qty); res.json({ bundle: bundleOut(u.rows[0]), reissued: u.rows[0].reissued });
  });
  r.get("/:id/events", async (req, res) => {
    const id = whole(req.params.id, 1e9); if (id === null) { res.status(400).json({ message: "Bad run" }); return; }
    const q = await pool.query("SELECT * FROM bundle_events WHERE run_id = $1 ORDER BY id DESC LIMIT 200", [id]);
    res.json({ events: q.rows.map((e: any) => ({ no: e.no, at: e.at, kind: e.kind, qty: e.qty, toNo: e.to_no, reason: e.reason, note: e.note, by: e.by_user })) });
  });

  r.delete("/:id", requireAdmin, async (req, res) => {
    const id = whole(req.params.id, 1e9);
    if (id === null) {
      res.status(400).json({ message: "Bad run" });
      return;
    }
    await pool.query("DELETE FROM bundles WHERE run_id = $1", [id]);
    await pool.query("DELETE FROM bundle_runs WHERE id = $1", [id]);
    res.json({ ok: true });
  });

  return r;
}

// Demo only: one run, part-way through, so the page has something to show. Made once, when there are no runs at all.
export async function seedDemoBundles(pool: Pool): Promise<void> {
  await initBundles(pool);
  const have = await pool.query("SELECT 1 FROM bundle_runs LIMIT 1");
  if (have.rows.length) return;
  const sizes: BundleSize[] = [{ size: "5-6", qty: 308 }, { size: "7-8", qty: 488 }, { size: "9-10", qty: 488 }, { size: "11-12", qty: 388 }, { size: "13-14", qty: 368 }];
  const ins = await pool.query(
    "INSERT INTO bundle_runs (style, cut_sheet, customer, colour, order_no, bundle_size, sizes, created_at, created_by) VALUES ('DEMO-517','1001','Demo retailer','Multi','PO-1001',10,$1,$2,'Demo') RETURNING id",
    [JSON.stringify(sizes), new Date().toISOString()],
  );
  const id = ins.rows[0].id;
  const defs = makeBundles(sizes, 10);
  const values: any[] = [];
  const rows = defs.map((d, i) => {
    values.push(id, d.no, d.size, d.qty);
    return "($" + (i * 4 + 1) + ",$" + (i * 4 + 2) + ",$" + (i * 4 + 3) + ",$" + (i * 4 + 4) + ")";
  });
  await pool.query("INSERT INTO bundles (run_id, no, size, qty) VALUES " + rows.join(","), values);
  // The first 80 bundles are on the line, the first 55 of those are off it with a few rejects
  const t0 = Date.now() - 6 * 3600 * 1000;
  for (const d of defs.slice(0, 80)) {
    const on = new Date(t0 + d.no * 60000).toISOString();
    if (d.no <= 55) {
      const rejects = d.no % 7 === 0 ? 1 + (d.no % 3) : 0;
      await pool.query("UPDATE bundles SET on_line = $3, off_line = $4, perfects = $5, rejects = $6 WHERE run_id = $1 AND no = $2", [id, d.no, on, new Date(t0 + d.no * 60000 + 2400000).toISOString(), d.qty - rejects, rejects]);
    } else {
      await pool.query("UPDATE bundles SET on_line = $3 WHERE run_id = $1 AND no = $2", [id, d.no, on]);
    }
  }
}
