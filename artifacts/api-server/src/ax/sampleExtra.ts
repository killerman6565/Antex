import { addDays, saToday } from "@workspace/production-calc/antex";
import { nextDocNo } from "../lib/docNumbers";
import { setSetting, settings, type Q } from "./util";
import { parseOrderText } from "./orders";

// The rest of the sample data: everything outside the orders themselves, so no page in the app is empty in a demo.
// Suppliers and purchase orders, spares, breakdowns, planned services, calls, today's roster and attendance, skills, quotes, yarn waste, yarn issued to jobs, checklist entries and order requests in the inbox.
// Every row's id is remembered in the setting sampleExtra so Clear sample data removes exactly these rows.
type Rng = () => number;
const MARK = "sample";
const WASTE_CATS = ["Beam row", "Weft", "Warping", "Bobbins", "Spandex tail", "Yarn ends"];
const SUPPLIERS = ["Sample supplier A", "Sample supplier B", "Sample supplier C", "Sample supplier D"];
const SPARES: [string, string, string, number, number, number][] = [
  ["SP-001", "Knitting needles, box of 50", "Knitting", 4, 6, 480], ["SP-002", "Latch hooks, box of 100", "Knitting", 9, 4, 350], ["SP-003", "Drive belt 12 mm", "Drives", 2, 5, 220],
  ["SP-004", "Bearing 6204", "Drives", 14, 6, 95], ["SP-005", "Solenoid valve", "Pneumatics", 3, 2, 640], ["SP-006", "Proximity sensor", "Electrical", 1, 3, 410],
  ["SP-007", "Feeder tension spring", "Looms", 22, 10, 38], ["SP-008", "Lubricant, 5 L", "General", 6, 3, 310],
];

export async function loadExtra(q: Q, R: Rng): Promise<Record<string, number>> {
  const ids: Record<string, number[]> = {}; const today = saToday(); const out: Record<string, number> = {};
  const pick = <T,>(a: T[]): T => a[Math.floor(R() * a.length)]; const between = (a: number, b: number) => a + R() * (b - a);
  const ago = (days: number, hour = 9) => new Date(new Date(addDays(today, -days) + "T00:00:00+02:00").getTime() + hour * 3600e3);
  const ins = async (table: string, row: Record<string, unknown>) => {
    const cols = Object.keys(row); const r = (await q(`INSERT INTO ${table} (${cols.map((c) => '"' + c + '"').join(",")}) VALUES (${cols.map((_, i) => "$" + (i + 1)).join(",")}) RETURNING id`, cols.map((c) => row[c])))[0];
    (ids[table] ||= []).push(r.id); return r.id as number;
  };
  const people: any[] = await q("SELECT clock, name, dept, shift FROM ax_people WHERE active ORDER BY clock");
  const machines: any[] = await q("SELECT code, name, dept, grp FROM ax_machines WHERE active AND kind = 'production' ORDER BY code");
  const personFor = (dept: string) => { const l = people.filter((p) => p.dept === dept); return pick(l.length ? l : people); };
  const workdays: string[] = []; for (let d = 0; workdays.length < 5; d++) { const day = addDays(today, -d); const dow = new Date(day + "T12:00:00Z").getUTCDay(); if (dow !== 0 && dow !== 6) workdays.push(day); }

  const rot: Record<string, number> = {};
  // the people running the sample jobs: real names on the tablet's My machines, and today's machine assignments
  for (const r of await q("SELECT r.id, r.machine, j.dept, (r.ended_at IS NULL) AS live FROM ax_runs r JOIN ax_jobs j ON j.id = r.job_id WHERE r.operator = 'sample'")) {
    // shortcut: three operators for each department share its running machines, so the tablet shows one person with several machines
    const pool = people.filter((x) => x.dept === r.dept).slice(0, 3); const p = (pool.length ? pool : people)[(rot[r.dept] = (rot[r.dept] || 0) + 1) % (pool.length || people.length)];
    await q("UPDATE ax_runs SET operator = $2 WHERE id = $1", [r.id, p.clock + " " + p.name]);
    if (r.live) await q("INSERT INTO ax_assignments (day, shift, machine, operator, by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING", [today, p.shift || "Day A", r.machine, p.clock, MARK]);
  }

  // suppliers, prices and purchase orders (some received, some open, one late)
  for (const [i, name] of SUPPLIERS.entries()) await ins("ax_suppliers", { name, lead_days: 5 + i * 3, terms: i % 2 ? "30 days" : "Cash on delivery", rating: 3 + (i % 3), contact: "", phone: "", notes: MARK });
  const mats: string[] = (await q("SELECT DISTINCT material_code FROM ax_mat_lots WHERE received_by = $1 ORDER BY 1", [MARK])).map((r: any) => r.material_code);
  const price = new Map<string, number>();
  for (const m of mats) { const p = Math.round(between(48, 150) * 100) / 100; price.set(m, p); await ins("ax_material_prices", { material_code: m, price_per_kg: Math.round(p * 0.93 * 100) / 100, source: MARK, effective_from: addDays(today, -120), by: MARK }); await ins("ax_material_prices", { material_code: m, price_per_kg: p, source: MARK, effective_from: addDays(today, -30), by: MARK }); }
  for (const l of await q("SELECT id, material_code FROM ax_mat_lots WHERE received_by = $1", [MARK])) await q("UPDATE ax_mat_lots SET supplier = $2, price_per_kg = $3 WHERE id = $1", [l.id, pick(SUPPLIERS), price.get(l.material_code) ?? null]);
  const poPlan: [string, number, number][] = [["closed", 40, 0], ["closed", 26, 0], ["closed", 14, 0], ["part", 9, 1], ["sent", 4, 0], ["sent", 12, -2], ["draft", 1, 0]];
  for (const [status, daysAgo, late] of poPlan) {
    const no = await nextDocNo("PO", q, 5); const supplier = pick(SUPPLIERS); const sent = status === "draft" ? null : ago(daysAgo);
    const po = await ins("ax_purchase_orders", { no, supplier, status, expected: addDays(today, status === "closed" ? -daysAgo + 7 : late < 0 ? -2 : 6), notes: MARK, created_by: MARK, created_at: ago(daysAgo + 1), sent_at: sent, closed_at: status === "closed" ? ago(daysAgo - 6) : null });
    for (const m of [...mats].sort(() => R() - 0.5).slice(0, 2)) {
      const qty = Math.round(between(400, 1800)); const got = status === "closed" ? qty : status === "part" ? Math.round(qty / 2) : 0;
      const line = await ins("ax_po_lines", { po_id: po, material_code: m, qty_kg: qty, price_per_kg: price.get(m) ?? 80, received_kg: got });
      if (got) await ins("ax_po_receipts", { po_id: po, line_id: line, kg: got, received_at: ago(Math.max(1, daysAgo - 6)), by: MARK });
    }
  }
  out.suppliers = SUPPLIERS.length; out.purchaseOrders = poPlan.length;

  // spares, breakdowns (a few machines repeat the same fault), planned services and the stops booked for them
  const spareIds: number[] = []; for (const [code, name, grp, onHand, min, cost] of SPARES) spareIds.push(await ins("ax_spares", { code, name, grp, on_hand: onHand, min_qty: min, unit_cost: cost, location: "Workshop store" }));
  const repeat = machines.slice(0, 3); let bd = 0;
  for (let i = 0; i < 18; i++) {
    const m = i < 9 ? repeat[i % 3] : pick(machines); const modes: any[] = await q("SELECT name FROM ax_failure_modes WHERE grp = $1 AND active ORDER BY sort", [m.grp]); if (!modes.length) continue;
    const mode = i < 9 ? modes[i % 3 % modes.length].name : pick(modes).name; const start = new Date(ago(Math.floor(between(1, 88)), between(6, 15)).getTime()); const mins = Math.round(between(20, 260));
    const open = i === 17; const who = personFor(m.dept);
    const id = await ins("ax_breakdowns", { machine: m.code, dept: m.dept, failure_mode: mode, description: open ? "Reported by the operator" : "", reported_by: who.name, fixed_by: open ? "" : "Workshop", started_at: open ? new Date(Date.now() - 50 * 60e3) : start, ended_at: open ? null : new Date(start.getTime() + mins * 60e3), root_cause: open ? "" : pick(["Wear", "Dirt build-up", "Loose fitting", "Operator error", "Old part"]), action: open ? "" : "Replaced and tested", cost: open ? null : Math.round(between(0, 1800)), marked_down: false });
    if (!open && R() < 0.6) { const si = Math.floor(R() * SPARES.length); await ins("ax_breakdown_parts", { breakdown_id: id, spare_id: spareIds[si], name: SPARES[si][1], qty: 1 + Math.floor(R() * 2), unit_cost: SPARES[si][5] }); }
    bd++;
  }
  out.breakdowns = bd;
  const svc: { id: number; machine: string }[] = [];
  for (const [i, m] of machines.slice(3, 15).entries()) {
    const every = 30; const since = [8, 12, 21, 27, 33, 44][i % 6]; const last = ago(since);
    const id = await ins("ax_services", { machine: m.code, name: "Grease and check", basis: "days", every, last_done_at: last, note: MARK }); svc.push({ id, machine: m.code });
    for (const k of [0, 1]) await ins("ax_service_log", { service_id: id, machine: m.code, name: "Grease and check", done_at: new Date(last.getTime() - k * every * 86400e3), done_by: personFor(m.dept).name, note: "" });
  }
  const nextWed = (() => { for (let d = 1; d < 8; d++) { const day = addDays(today, d); if (new Date(day + "T12:00:00Z").getUTCDay() === 3) return day; } return addDays(today, 3); })();
  for (const s of svc.slice(0, 2)) await ins("ax_blocks", { machine: s.machine, starts_at: new Date(nextWed + "T07:00:00+02:00"), ends_at: new Date(nextWed + "T11:00:00+02:00"), kind: "service", note: "Planned service", service_id: s.id, created_by: MARK });
  out.services = svc.length;

  // calls for help: most answered, two still open
  const callKinds = ["supervisor", "maintenance", "stores", "quality", "yarn"];
  for (let i = 0; i < 12; i++) {
    const m = pick(machines); const raised = i < 2 ? new Date(Date.now() - (i ? 4 : 14) * 60e3) : ago(Math.floor(between(0, 14)), between(6, 15)); const ack = i < 2 ? (i ? new Date(raised.getTime() + 2 * 60e3) : null) : new Date(raised.getTime() + between(2, 14) * 60e3);
    await ins("ax_calls", { kind: i === 0 ? "maintenance" : i === 1 ? "yarn" : pick(callKinds), machine: m.code, dept: m.dept, note: "", raised_by: MARK, raised_at: raised, ack_by: ack ? personFor(m.dept).name : "", ack_at: ack, closed_by: i < 2 ? "" : personFor(m.dept).name, closed_at: i < 2 ? null : new Date(raised.getTime() + between(20, 90) * 60e3) });
  }
  out.calls = 12;

  // roster, attendance (the last five working days) and skills
  for (const day of workdays) for (const p of people) {
    await q("INSERT INTO ax_roster (day, clock, shift, by) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [day, p.clock, p.shift || "Day A", MARK]);
    const x = R(); const status = x < 0.84 ? "present" : x < 0.89 ? "late" : x < 0.93 ? "absent" : x < 0.96 ? "sick" : x < 0.98 ? "leave" : "training";
    await q("INSERT INTO ax_attendance (day, clock, status, note, by) VALUES ($1,$2,$3,'',$4) ON CONFLICT DO NOTHING", [day, p.clock, status, MARK]);
  }
  out.people = people.length;

  // quotes, yarn waste, yarn issued to the finished jobs, checklist entries
  for (const l of await q("SELECT l.id, l.order_id, l.product_code FROM ax_order_lines l JOIN ax_orders o ON o.id = l.order_id WHERE o.created_by = $1 ORDER BY l.id LIMIT 12", [MARK])) {
    const p = Math.round(between(2.2, 9) * 100) / 100; await ins("ax_quotes", { line_id: l.id, order_id: l.order_id, product_code: l.product_code, price_per_m: p, est_cost_per_m: Math.round(p * between(0.55, 0.85) * 100) / 100, note: MARK, by: MARK });
  }
  for (let i = 0; i < 32; i++) { const m = pick(machines); await ins("ax_waste", { dept: m.dept, machine: m.code, category: pick(WASTE_CATS), kg: Math.round(between(0.4, 9) * 10) / 10, operator: MARK, at: ago(Math.floor(between(0, 29)), between(7, 15)), note: MARK }); }
  for (const j of await q("SELECT j.id, j.order_id, j.metres, j.product_code, j.actual_end FROM ax_jobs j JOIN ax_orders o ON o.id = j.order_id WHERE o.created_by = $1 AND j.status = 'done' AND j.kind = 'main'", [MARK])) {
    for (const b of await q("SELECT material_code, kg_per_100m FROM ax_bom WHERE product_code = $1", [j.product_code])) {
      const lot = (await q("SELECT id FROM ax_mat_lots WHERE material_code = $1 ORDER BY id LIMIT 1", [b.material_code]))[0];
      await q("INSERT INTO ax_mat_txns (material_code, lot_id, kind, qty, job_id, order_id, machine, by, at, note) VALUES ($1,$2,'issue',$3,$4,$5,'',$6,$7,$6)", [b.material_code, lot ? lot.id : null, -Math.round(Number(j.metres) * Number(b.kg_per_100m) * 1.04) / 100, j.id, j.order_id, MARK, j.actual_end || new Date()]);
    }
  }
  // what was issued comes off the lot, as it does in real use; a lot that would run out was simply received bigger
  await q("UPDATE ax_mat_lots l SET qty_in = l.qty_in + greatest(0, 50 - (l.qty_in + x.used)) FROM (SELECT lot_id, sum(qty) AS used FROM ax_mat_txns WHERE kind = 'issue' AND by = $1 GROUP BY lot_id) x WHERE x.lot_id = l.id", [MARK]);
  await q("UPDATE ax_mat_txns t SET qty = l.qty_in FROM ax_mat_lots l WHERE t.lot_id = l.id AND t.kind = 'receive' AND l.id IN (SELECT lot_id FROM ax_mat_txns WHERE kind = 'issue' AND by = $1)", [MARK]);
  await q("UPDATE ax_mat_lots l SET qty = l.qty_in + x.used FROM (SELECT lot_id, sum(qty) AS used FROM ax_mat_txns WHERE kind = 'issue' AND by = $1 GROUP BY lot_id) x WHERE x.lot_id = l.id", [MARK]);
  const defs: any[] = await q("SELECT code, dept, parameters FROM ax_checklist_defs ORDER BY code");
  for (let i = 0; i < 24 && defs.length; i++) {
    const d = pick(defs); const ms = machines.filter((m) => !d.dept || m.dept === d.dept); const m = pick(ms.length ? ms : machines);
    await ins("ax_checklist_entries", { def_code: d.code, machine: m.code, slot: "", operator: personFor(m.dept).clock + " " + personFor(m.dept).name, values: JSON.stringify(Object.fromEntries((d.parameters || []).map((p: string) => [p, "OK"]))), at: ago(Math.floor(between(0, 6)), between(7, 15)) });
  }

  // skills for the skills matrix, goods-in inspections, shift notes, huddle actions, one factory calendar entry and a stock count in progress
  let skillRows: any[] = await q("SELECT id FROM ax_skills WHERE active");
  if (!skillRows.length) for (const [i, [name, dept]] of ([["Knit machines", "knitting"], ["Warping", "knitting"], ["Loom setting", "weaving"], ["Braid machines", "braiding"], ["Packing", ""]] as [string, string][]).entries()) skillRows.push({ id: await ins("ax_skills", { name, dept, sort: i + 1 }) });
  for (const p of people.slice(0, 24)) for (const s of skillRows) if (R() < 0.8) await q("INSERT INTO ax_person_skills (clock, skill_id, level, by) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [p.clock, s.id, 1 + Math.floor(R() * 4), MARK]);
  for (const l of await q("SELECT id FROM ax_mat_lots WHERE received_by = $1 ORDER BY id LIMIT 8", [MARK])) await ins("ax_inspections", { lot_id: l.id, result: R() < 0.85 ? "pass" : "concession", checks: JSON.stringify({ countOk: true, colourOk: true, packagingOk: true, weightOk: true, dyeLotOk: true }), note: MARK, by: MARK, at: ago(Math.floor(between(1, 20))) });
  for (const [i, t] of ["Warping ahead of plan, beams ready for loom 4", "Knitting machine 7 waiting on elastic for the next order", "Two operators on training today", "Packing short of boxes for the afternoon", "Dyed yarn delivery due before noon"].entries()) await ins("ax_shift_notes", { day: today, shift: i % 2 ? "Day B" : "Day A", dept: ["weaving", "knitting", "", "braiding", ""][i], kind: "note", text: t, by: MARK });
  for (const [i, t] of ["Check feeder spring stock before Friday", "Move braiding job to machine 2 if machine 1 stays down", "Confirm despatch slot for the Cape Town order"].entries()) await ins("ax_huddle_actions", { day: today, dept: ["knitting", "braiding", ""][i], text: t, owner: personFor("knitting").name, due: addDays(today, 1 + i), status: "open", by: MARK });
  await q("INSERT INTO ax_calendar (day, kind, note, by) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [addDays(today, 6), "closed", "Sample public holiday", MARK]);
  const takeLots: any[] = await q("SELECT id, material_code, label, lot, location, qty::float AS qty FROM ax_mat_lots WHERE qty > 0 ORDER BY id LIMIT 6");
  if (takeLots.length) {
    const take = await ins("ax_stock_takes", { no: await nextDocNo("AXST", q, 5), scope: "All locations", note: MARK, created_by: MARK });
    for (const [i, l] of takeLots.entries()) await q("INSERT INTO ax_stock_take_lines (take_id, lot_id, material_code, label, lot, location, expected_kg, counted_kg, counted_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [take, l.id, l.material_code, l.label, l.lot, l.location, l.qty, i < 4 ? Math.round(l.qty * (i === 2 ? 0.97 : 1) * 10) / 10 : null, i < 4 ? MARK : ""]);
  }

  // order requests waiting in the inbox
  const prods: any[] = await q("SELECT DISTINCT product_code FROM ax_order_lines l JOIN ax_orders o ON o.id = l.order_id WHERE o.created_by = $1 LIMIT 6", [MARK]);
  for (const [i, p] of prods.slice(0, 4).entries()) {
    const customer = "Sample customer " + "ABCDEF"[i]; const body = `Please order for ${customer}\nPO No: PO-${7100 + i * 37}\n${p.product_code} ${(2 + i) * 500} m\nDelivery by ${addDays(today, 10 + i)}`;
    let parsed: unknown = null; try { parsed = await parseOrderText(body); } catch { parsed = null; }
    await ins("ax_inbox", { received_at: ago(i === 3 ? 2 : 0, 8 + i), mailbox: ["orders", "sales", "factory", "orders"][i], from_addr: "buyer" + i + "@example.com", subject: "Order request " + (7100 + i * 37), body, source: "forwarded", status: "new", parsed: parsed ? JSON.stringify(parsed) : null, created_by: MARK });
  }
  out.inbox = prods.slice(0, 4).length;

  // Four weeks of run history so the dashboards show real figures: one run each working day on every production machine, covering about 75 to 100 percent of the working day, with a few stops
  // (the lost time chart) and some rejects (the rejects chart). The rows hang on finished sample jobs, so Clear sample data removes them with those jobs.
  // shortcut: history rows are not tracked in the sampleExtra setting, they go with their jobs; they do not count towards a job's metres.
  const hist: any[] = await q("SELECT j.id, j.product_code, j.dept, p.run_rate_mpm::float AS rate, p.piece_weight_gpm::float AS gpm FROM ax_jobs j JOIN ax_products p ON p.code = j.product_code WHERE j.created_by = 'sample' AND j.status = 'done' AND j.kind = 'main'");
  const timeJob = new Map<string, number>(); // one job per department that only holds machine time: it made nothing, so it is never costed
  const STOP_WORDS: [string, number][] = [["Yarn break", 4], ["Mechanical breakdown", 3], ["Changeover", 3], ["Waiting for material", 2], ["No operator", 2], ["Beam change", 2], ["Quality check", 1]];
  const bag = STOP_WORDS.flatMap(([w, n]) => Array(n).fill(w) as string[]); const REJ = ["Wavey", "Double yarn", "Missing rubber", "Dirty yarn", "Broken ends"];
  let histRuns = 0;
  if (hist.length) for (const m of machines) {
    const pool = hist.filter((j) => j.dept === m.dept); const job = pick(pool.length ? pool : hist);
    const base = between(0.74, 1.0);
    let own = timeJob.get(m.dept);
    if (!own) { own = (await q("INSERT INTO ax_jobs (no, kind, product_code, product_name, customer, dept, metres, status, actual_start, created_by) VALUES ($1,'main',$2,'Sample machine history','',$3,0,'done', now() - interval '30 days','sample') RETURNING id", ["SH-" + m.dept, job.product_code, m.dept]))[0].id as number; timeJob.set(m.dept, own); }
    for (let d = 0; d <= 28; d++) {
      const day = addDays(today, -d); const dow = new Date(day + "T12:00:00Z").getUTCDay(); if (dow === 0 || dow === 6) continue;
      const day0 = new Date(day + "T00:00:00+02:00").getTime(); const start = new Date(day0 + 7 * 3600e3);
      const f = Math.max(0.5, Math.min(1, base + between(-0.1, 0.06))); const end = new Date(Math.min(start.getTime() + f * 8.6 * 3600e3, Date.now() - 300e3)); if (end.getTime() <= start.getTime() + 600e3) continue;
      // a day the machine was already on a sample job gets no history: one head cannot run two jobs at once
      if ((await q("SELECT 1 FROM ax_runs WHERE machine = $1 AND started_at < $3 AND coalesce(ended_at, now()) > $2 LIMIT 1", [m.code, start, end])).length) continue;
      await q("INSERT INTO ax_runs (job_id, machine, lane, heads, operator, started_at, ended_at, metres, end_kind) VALUES ($1,$2,1,1,$3,$4,$5,0,'finished')", [own, m.code, "history", start, end]); histRuns++;
      for (let k = Math.floor(R() * 3); k > 0; k--) { const s0 = new Date(start.getTime() + between(30, 400) * 60e3); const len = Math.round(between(5, 40)); await q("INSERT INTO ax_stops (machine, job_id, scope, dept, reason, off_standard, operator, started_at, ended_at) VALUES ($1,$2,'machine',$3,$4,false,$5,$6,$7)", [m.code, job.id, m.dept, pick(bag), MARK, s0, new Date(s0.getTime() + len * 60e3)]); }
      // what that run made, and a few rejects in proportion to it, so the reject rate on the sample is a believable one
      const made = Math.round(((end.getTime() - start.getTime()) / 60e3) * (job.rate || 4) * between(0.75, 0.9));
      await q("INSERT INTO ax_output (job_id, machine, metres, operator, at) VALUES ($1,$2,$3,$4,$5)", [own, m.code, made, "history", end]);
      if (R() < 0.3) await q("INSERT INTO ax_rejects (job_id, product_code, machine, dept, stage, kg, metres, reason, operator, at) VALUES ($1,$2,$3,$4,'machine',$5,0,$6,$7,$8)", [own, job.product_code, m.code, m.dept, Math.max(0.1, Math.round((made * (job.gpm || 2) / 1000) * between(0.004, 0.025) * 10) / 10), pick(REJ), MARK, new Date(start.getTime() + between(60, 480) * 60e3)]);
    }
  }
  out.historyRuns = histRuns;
  await setSetting("sampleExtra", ids);
  return out;
}

export async function clearExtra(q: Q): Promise<void> {
  const ids = ((await settings()).sampleExtra || {}) as Record<string, number[]>; const of = (t: string) => ids[t] || [];
  for (const t of ["ax_po_receipts", "ax_po_lines"]) await q(`DELETE FROM ${t} WHERE po_id = ANY($1::int[])`, [of("ax_purchase_orders")]);
  await q("DELETE FROM ax_breakdown_parts WHERE breakdown_id = ANY($1::int[])", [of("ax_breakdowns")]);
  await q("DELETE FROM ax_person_skills WHERE by = $1", [MARK]);
  await q("DELETE FROM ax_blocks WHERE created_by = $1", [MARK]);
  await q("DELETE FROM ax_stock_take_lines WHERE take_id = ANY($1::int[])", [of("ax_stock_takes")]);
  await q("DELETE FROM ax_stock_takes WHERE id = ANY($1::int[])", [of("ax_stock_takes")]);
  await q("DELETE FROM ax_calendar WHERE by = $1", [MARK]);
  await q("DELETE FROM ax_service_log WHERE service_id = ANY($1::int[])", [of("ax_services")]);
  for (const t of ["ax_purchase_orders", "ax_suppliers", "ax_material_prices", "ax_spares", "ax_breakdowns", "ax_services", "ax_calls", "ax_quotes", "ax_waste", "ax_checklist_entries", "ax_inbox", "ax_inspections", "ax_shift_notes", "ax_huddle_actions", "ax_skills"]) await q(`DELETE FROM ${t} WHERE id = ANY($1::int[])`, [of(t)]);
  for (const t of ["ax_assignments", "ax_attendance", "ax_roster", "ax_person_skills"]) await q(`DELETE FROM ${t} WHERE by = $1`, [MARK]);
  await q("DELETE FROM ax_settings WHERE key = 'sampleExtra'");
}
