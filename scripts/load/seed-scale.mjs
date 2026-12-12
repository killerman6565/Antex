// Scale seed: turns a demo-seeded database into a site the size of the target (default: 30 lines, 1,300 operators,
// 600 open and 3,000 closed jobs, a year of scores and roll calls, a million bundles, 200,000 stock movements).
// It writes straight to the database, so it runs in a minute or two. Run it on a COPY of a seeded database:
//   DATABASE_URL=postgres://... node scripts/load/seed-scale.mjs [--lines 30] [--operators 1300] [--open 600] [--closed 3000] [--days 365] [--bundles 1000000] [--stock 200000]
// A small factory: --lines 5 --operators 200 --open 60 --closed 300 --bundles 60000 --stock 20000
import { createRequire } from "node:module";
const require = createRequire(new URL("../../artifacts/api-server/package.json", import.meta.url));
const { Client } = require("pg");

const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const LINES = arg("lines", 30), OPS = arg("operators", 1300), OPEN = arg("open", 600), CLOSED = arg("closed", 3000), DAYS = arg("days", 365), BUNDLES = arg("bundles", 1000000), STOCK = arg("stock", 200000);
const url = process.env.DATABASE_URL; if (!url) { console.error("Set DATABASE_URL"); process.exit(1); }
const c = new Client({ connectionString: url }); await c.connect();
const q = (s, p) => c.query(s, p);
const t0 = Date.now(); const lap = (m) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6) + "s  " + m);

if ((await q("select count(*)::int n from orders where order_no like '%/S%'")).rows[0].n > 0) { console.error("This database already has scale data (orders with /S in the number). Start from a fresh copy."); process.exit(1); }

// ---- lines and operators (ref data; the robot lines are the ref lines that carry a robotLineId)
const refLines = (await q("select data from ref_data where key='lines'")).rows[0].data;
const robotIds = refLines.filter((l) => l.robotLineId).map((l) => l.robotLineId);
for (let i = 1; robotIds.length < LINES; i++) {
  const id = "sl-" + i; if (refLines.some((l) => l.id === id)) { robotIds.push(id); continue; }
  refLines.push({ id, name: "Line S" + i, active: true, operators: "43", efficiency: "65", omLineName: "Line S" + i, minutesPerDay: "480", robotLineId: id, robotTarget: "120", robotGarmentId: "" });
  robotIds.push(id);
}
await q("update ref_data set data=$1 where key='lines'", [JSON.stringify(refLines)]);
const FIRST = ["Thandi", "Nomvula", "Zanele", "Lindiwe", "Palesa", "Ayanda", "Busisiwe", "Naledi", "Refilwe", "Sipho", "Themba", "Lerato", "Mpho", "Thabo", "Nokuthula", "Ntombi", "Zodwa", "Precious", "Gift", "Lucky", "Anele", "Khanyi", "Dineo", "Karabo", "Boitumelo", "Siyabonga", "Andile", "Bongani", "Tumelo", "Zinhle"];
const LAST = ["Mokoena", "Dlamini", "Khumalo", "Nkosi", "Zulu", "Sithole", "Ndlovu", "Mahlangu", "Molefe", "Ngcobo", "Mthembu", "Radebe", "Tshabalala", "Moyo", "Cele", "Buthelezi", "Mabaso", "Maseko", "Zungu", "Pillay"];
const ops = (await q("select data from ref_data where key='operators'")).rows[0].data;
for (let i = ops.length + 1; i <= OPS; i++) ops.push({ id: "op-" + String(i).padStart(4, "0"), name: FIRST[(i * 7) % FIRST.length] + " " + LAST[(i * 13) % LAST.length], active: true, startDate: "2025-0" + (1 + (i % 9)) + "-" + String(1 + (i % 27)).padStart(2, "0"), employeeNo: "E" + (1000 + i), homeLineId: "" });
ops.forEach((o, i) => { o.homeLineId = robotIds[i % robotIds.length]; });
await q("update ref_data set data=$1 where key='operators'", [JSON.stringify(ops)]);
lap(`${robotIds.length} robot lines, ${ops.length} operators`);

// ---- a year of working days
await q("create temp table days as select to_char(d,'YYYY-MM-DD') as day from generate_series(current_date - $1::int, current_date - 1, '1 day') d where extract(isodow from d) < 6", [DAYS]);
await q("create temp table lns (id text)"); await q("insert into lns select unnest($1::text[])", [robotIds]);
await q("create temp table opn (id text, line_id text)"); await q("insert into opn select unnest($1::text[]), unnest($2::text[])", [ops.map((o) => o.id), ops.map((o) => o.homeLineId)]);

await q(`insert into robot_attendance (day, operator_id, line_id, status, reason, note, updated, minutes_missed)
  select d.day, o.id, o.line_id, case when random() < 0.93 then '' when random() < 0.6 then 'absent' when random() < 0.5 then 'leave' else 'late' end, '', '', '', 0
  from days d cross join opn o on conflict do nothing`);
lap("roll calls");
await q(`insert into robot_targets (day, line_id, target, garment) select d.day, l.id, 120, '' from days d cross join lns l on conflict do nothing`);
await q(`insert into robot_scores (day, line_id, slot_id, value)
  select d.day, l.id, 's' || s, round(120 * (0.65 + random() * 0.5)) from days d cross join lns l cross join generate_series(1,9) s on conflict do nothing`);
await q(`insert into robot_daily (day, line_id, total, hourly, target, slots_filled)
  select day, line_id, sum(value), round(avg(value)), 120, count(*) from robot_scores group by 1,2 on conflict do nothing`);
await q(`insert into robot_dash_daily (day, line_id, total, hourly_target, slots_filled, slots, operators, minutes_worked, smv, earned_minutes, garment, order_no, customer, rostered, absent, on_leave, present_minutes, off_standard_minutes, shift_minutes, scored_minutes, present_source)
  select d.day, l.id, t.total, 120, 9, 9, 8, 510, 6, t.total * 6, 'Shirts', 'SCALE', 'Scale test', 8, 0, 0, 8 * 510, round(random() * 200), 510, 510, 'run' from days d cross join lns l
  join (select day, line_id, sum(value) as total from robot_scores group by 1,2) t on t.day = d.day and t.line_id = l.id on conflict do nothing`);
await q(`insert into robot_run (day, line_id, order_id, order_no, customer, style, garment_id, garment, smv, operators, minutes, efficiency)
  select d.day, l.id, '', 'SCALE', 'Scale test', 'Scale shirt', '', 'Shirts', 6, 8, 510, 0 from days d cross join lns l on conflict do nothing`);
await q(`insert into robot_losses (day, line_id, quality, notes) select d.day, l.id, '{}'::jsonb, '' from days d cross join lns l on conflict do nothing`);
lap("scores, daily, dash, run, losses");

// ---- jobs: clones of the demo jobs, with everything that hangs off them
const src = (await q("select id, (status in ('Dispatched','Cancelled')) as closed from orders where order_no not like '%/S%' order by id")).rows;
const so = src.filter((r) => !r.closed).map((r) => r.id), sc = src.filter((r) => r.closed).map((r) => r.id);
const pairs = []; for (let n = 1; n <= OPEN + CLOSED; n++) { const pool = n <= OPEN ? so : sc; pairs.push([n, pool[n % pool.length]]); }
await q("create temp table gen (n int, src int)");
await q("insert into gen select * from unnest($1::int[], $2::int[])", [pairs.map((p) => p[0]), pairs.map((p) => p[1])]);
const ocols = (await q("select column_name from information_schema.columns where table_name='orders' and column_name not in ('id','order_no','delivery_date','prediction','predicted_at','predicted_completion','line_ids') order by ordinal_position")).rows.map((r) => '"' + r.column_name + '"');
await q(`insert into orders (order_no, delivery_date, ${ocols.join(",")})
  select o.order_no || '/S' || g.n, case when o.delivery_date ~ '^\\d{4}-\\d\\d-\\d\\d$' then to_char(o.delivery_date::date + ((g.n * 7) % 120 - 40), 'YYYY-MM-DD') else o.delivery_date end, ${ocols.map((x) => "o." + x).join(",")}
  from gen g join orders o on o.id = g.src`);
await q("create temp table omap as select g.n, g.src as old, o.id as new from gen g join orders o on o.order_no = (select order_no from orders where id = g.src) || '/S' || g.n");
await q("create index on omap(old)"); await q("create index on omap(new)");
await q("update orders o set line_ids = (select o2.line_ids from orders o2 where o2.id = m.old) from omap m where m.new = o.id");
lap(`${pairs.length} jobs`);

await q(`insert into order_colourways (order_id, colourway_id, colour, product_type, position)
  select m.new, c.colourway_id, c.colour, c.product_type, c.position from order_colourways c join omap m on m.old = c.order_id`);
await q(`insert into order_units (order_id, order_colourway_id, size, ordered, cut, online, offline, perfects, rejects, examined, packed, dispatched, selling_price, cost_price, position)
  select m.new, nc.id, u.size, u.ordered, u.cut, u.online, u.offline, u.perfects, u.rejects, u.examined, u.packed, u.dispatched, u.selling_price, u.cost_price, u.position
  from order_units u join omap m on m.old = u.order_id
  join order_colourways oc on oc.id = u.order_colourway_id
  join order_colourways nc on nc.order_id = m.new and nc.position = oc.position`);
for (const [t, cols] of [["cp_order_details", "seal_not_required, production_days, duration_mode, is_repeat"], ["cp_readiness", "item, status"], ["critical_path_actuals_v2", "step_key, actual_date"],
  ["cp_step_details", "step_key, skipped, outcome, fail_reason, late_reason, late_notes, assigned_to, manager, vendor_id, completed_by, target_date, comments"]]) {
  const cs = cols.split(", ");
  await q(`insert into ${t} (order_id, ${cols}) select m.new::text, ${cs.map((x) => "t." + x).join(", ")} from ${t} t join omap m on m.old::text = t.order_id on conflict do nothing`);
}
const csMax = Number((await q("select coalesce(max(id),0) m from cut_sheets")).rows[0].m);
await q(`insert into cut_sheets (id, cut_no, order_no, customer, status, data, order_id, vendor_id, units)
  select $1 + row_number() over (), s.cut_no || '/S' || m.n, o.order_no, s.customer, s.status, s.data, m.new, s.vendor_id, s.units
  from cut_sheets s join omap m on m.old = s.order_id join orders o on o.id = m.new`, [csMax]);
await q(`insert into invoices (inv_no, direction, kind, counterparty_type, counterparty_id, order_id, date, due_date, terms_days, currency, ex_rate, subtotal, vat, total, status, reference, fx_rate)
  select i.inv_no || '/S' || m.n, i.direction, i.kind, i.counterparty_type, i.counterparty_id, m.new, i.date, i.due_date, i.terms_days, i.currency, i.ex_rate, i.subtotal, i.vat, i.total, i.status, case when i.reference = '' then '' else i.reference || '/S' || m.n end, i.fx_rate
  from invoices i join omap m on m.old = i.order_id`);
lap("order units, critical path, cut sheets, invoices");

// ---- bundles: a million, in runs of about 170
const runs = Math.max(1, Math.round(BUNDLES / 170));
const tpl = (await q("select * from bundle_runs order by id limit 1")).rows[0];
if (tpl) {
  await q(`create temp table nr as select r as n, nextval('bundle_runs_id_seq') as id from generate_series(1,$1) r`, [runs]).catch(async () => { throw new Error("bundle_runs id is not a sequence"); });
  await q(`insert into bundle_runs (id, style, cut_sheet, customer, colour, order_no, bundle_size, sizes, created_at, created_by, line_id)
    select nr.id, $1, 'CS-' || nr.n, $2, $3, $4, 10, $5::jsonb, to_char(current_date - (nr.n % $6::int), 'YYYY-MM-DD'), 'scale', ($7::text[])[(nr.n % $8::int) + 1] from nr`,
    [tpl.style, tpl.customer, tpl.colour, tpl.order_no, JSON.stringify(tpl.sizes || {}), DAYS, robotIds, robotIds.length]);
  await q(`insert into bundles (run_id, no, size, qty, on_line, off_line, perfects, rejects, sorter, examiner, packer)
    select nr.id, b, (array['S','M','L','XL'])[1 + (b % 4)], 10, '', '', 10 - (case when random() < 0.04 then 1 else 0 end), case when random() < 0.04 then 1 else 0 end, '', '', '' from nr cross join generate_series(1,170) b`);
}
lap(`${runs} bundle runs, ${runs * 170} bundles`);

// ---- stock movements
await q(`insert into stock_txns (at, by_user, kind, item_id, sku_id, roll_id, lot_id, warehouse_id, location, qty, uom, unit_cost, value, doc_type, order_id, reason_id, grade, note)
  select now() - (random() * $1::int || ' days')::interval, 'scale', t.kind, t.item_id, t.sku_id, t.roll_id, t.lot_id, t.warehouse_id, t.location, t.qty, t.uom, t.unit_cost, t.value, t.doc_type, t.order_id, t.reason_id, t.grade, 'scale'
  from (select * from stock_txns order by id limit 500) t cross join generate_series(1, $2::int / 500 + 1)
  limit $2::int`, [DAYS, STOCK]);
lap("stock movements");

await q("analyze");
const counts = {}; for (const t of ["orders", "order_units", "robot_scores", "robot_attendance", "bundles", "stock_txns", "invoices", "cut_sheets"]) counts[t] = (await q(`select count(*)::int n from ${t}`)).rows[0].n;
console.log(counts);
await c.end();
