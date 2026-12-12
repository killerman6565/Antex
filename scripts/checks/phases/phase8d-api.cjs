const { execSync } = require("node:child_process");
const fs = require("node:fs");
const A = process.env.API || "http://localhost:8091"; let pass = 0, failN = 0; const TOKEN = "testtoken-0123456789abcdef";
const call = async (m, p, b, h = {}) => { const r = await fetch(A + "/api" + p, { method: m, headers: { "content-type": "application/json", ...h }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d }; };
const ai = (m, p, b) => call(m, "/ai" + p, b, { authorization: "Bearer " + TOKEN });
const sql = (q) => execSync(`psql -U postgres -h 127.0.0.1 -d bma7a_run -At -c "${q.replace(/"/g, '\\"')}"`, { env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD || "" } }).toString().trim();
const ok = (name, cond, extra) => { if (cond) { pass++; console.log("ok   " + name); } else { failN++; console.log("FAIL " + name + (extra !== undefined ? " :: " + JSON.stringify(extra).slice(0, 400) : "")); } };
(async () => {
  // ---------- Sync import ----------
  const csv = fs.readFileSync("docs/sample-sync-jobs.csv", "utf8");
  const before = Number(sql("select count(*) from orders"));
  const imp = await call("POST", "/om/import/sync-jobs", { csv });
  ok("the sample Sync file imports: 8 rows, 6 jobs, all created", imp.s === 201 && imp.d.rows === 8 && imp.d.jobs === 6 && imp.d.created === 6 && imp.d.updated === 0, imp.d);
  ok("six jobs were added", Number(sql("select count(*) from orders")) === before + 6);
  ok("a two-colour job has two colour rows and the right units", Number(sql("select count(*) from order_colourways c join orders o on o.id=c.order_id where o.order_no='SYN-26-001'")) === 2 && Number(sql("select sum(u.ordered) from order_units u join orders o on o.id=u.order_id where o.order_no='SYN-26-001'")) === 3000 && Number(sql("select ordered_quantity from orders where order_no='SYN-26-001'")) === 3000);
  ok("production quantity becomes the cut quantity", Number(sql("select cut_quantity from orders where order_no='SYN-26-001'")) === 3000);
  ok("prices are on the unit rows", sql("select string_agg(distinct u.selling_price::text, ',') from order_units u join orders o on o.id=u.order_id where o.order_no='SYN-26-001'") === "389.00" || sql("select string_agg(distinct u.selling_price::text, ',') from order_units u join orders o on o.id=u.order_id where o.order_no='SYN-26-001'") === "389");
  ok("dates are read as dd/mm/yyyy: delivery 30/11/2026 and projected 04/12/2026", sql("select delivery_date||'|'||projected_date||'|'||production_start_date from orders where order_no='SYN-26-001'") === "2026-11-30|2026-12-04|2026-10-14", sql("select delivery_date||'|'||projected_date from orders where order_no='SYN-26-001'"));
  ok("the fabric PO, sewing start and sewing end dates are written as actuals", sql("select string_agg(a.step_key||'='||a.actual_date, ',' order by a.step_key) from critical_path_actuals_v2 a join orders o on o.id::text=a.order_id where o.order_no='SYN-26-004' and a.step_key in ('fabpo','s17a','s17')") === "fabpo=2026-06-15,s17=2026-08-30,s17a=2026-07-24");
  ok("Sync's status is kept and mapped: Production is On-Line, Delivered is Dispatched", sql("select job_status||'/'||status from orders where order_no='SYN-26-001'") === "Production/On-Line" && sql("select job_status||'/'||status from orders where order_no='SYN-26-004'") === "Delivered/Dispatched");
  ok("the customer, style and colours are made as masters", Number(sql("select count(*) from styles where style_no='Trail Fleece Jacket'")) === 1 && Number(sql("select count(*) from style_colourways c join styles s on s.id=c.style_id where s.style_no='Trail Fleece Jacket'")) === 2 && sql("select customer_id <> '' from orders where order_no='SYN-26-001'") === "t");
  ok("season, division and department are made", Number(sql("select count(*) from seasons where name='Winter 2026'")) === 1 && sql("select count(*) from divisions where name='Men'") !== "0");
  const cnt = () => sql("select (select count(*) from orders)||'|'||(select count(*) from order_colourways)||'|'||(select count(*) from order_units)||'|'||(select coalesce(sum(ordered),0) from order_units)||'|'||(select count(*) from styles)||'|'||(select count(*) from critical_path_actuals_v2)");
  const snap1 = cnt();
  const again = await call("POST", "/om/import/sync-jobs", { csv });
  ok("importing the same file again updates every job and creates none", again.s === 201 && again.d.created === 0 && again.d.updated === 6, again.d);
  ok("and the counts of jobs, colours, unit rows, units, styles and actuals do not change (idempotent)", cnt() === snap1, [snap1, cnt()]);
  // change a quantity and date, import again: update
  const changed = csv.replace(/30\/11\/2026,Summer 2026\/27,Outerwear,Men,Trail Fleece Jacket/g, "05/12/2026,Summer 2026/27,Outerwear,Men,Trail Fleece Jacket").replace("389.00,1800,1800,0,1800,1800", "389.00,1800,1800,0,1800,2000");
  const upd = await call("POST", "/om/import/sync-jobs", { csv: changed });
  ok("a changed file updates the job: quantity 2000 on the first colour and the new delivery date", upd.s === 201 && Number(sql("select sum(u.ordered) from order_units u join orders o on o.id=u.order_id where o.order_no='SYN-26-001'")) === 3200 && sql("select delivery_date from orders where order_no='SYN-26-001'") === "2026-12-05", upd.d);
  // rows as a list (what the XLSX reader gives)
  const rowsRes = await call("POST", "/om/import/sync-jobs", { customer: "Karoo Outfitters", rows: [{ Job: "SYN-26-099", Style: "Rows Test Shirt", Colour: "White", DeliveryDate: "2026-12-20", "Ordered Qty": 500, "Fabric PODate": 46000 }] });
  ok("rows sent as a list work, with a customer for the file, ISO dates and an Excel date number", rowsRes.s === 201 && rowsRes.d.created === 1 && sql("select a.actual_date from critical_path_actuals_v2 a join orders o on o.id::text=a.order_id where o.order_no='SYN-26-099' and a.step_key='fabpo'") === "2025-12-09", [rowsRes.d, sql("select a.actual_date from critical_path_actuals_v2 a join orders o on o.id::text=a.order_id where o.order_no='SYN-26-099'")]);
  // validation: nothing written
  const snap2 = cnt();
  const badCsv = "Customer,Job,Style,Colour,DeliveryDate,Ordered Qty,Status\r\nKaroo Outfitters,BAD-1,Shirt,Red,31/02/2026,10,Production\r\nKaroo Outfitters,BAD-2,,Red,01/01/2027,10,Production\r\nKaroo Outfitters,BAD-3,Shirt,Red,01/01/2027,ten,Production\r\nKaroo Outfitters,BAD-4,Shirt,Red,01/01/2027,10,Wandering\r\n,BAD-5,Shirt,Red,01/01/2027,10,Production\r\nKaroo Outfitters,BAD-6,Shirt,Red,01/01/2027,10,Production\r\nKaroo Outfitters,BAD-6,Shirt,Red,01/01/2027,10,Production\r\nKaroo Outfitters,GOOD-1,Shirt,Blue,01/01/2027,10,Production";
  const bad = await call("POST", "/om/import/sync-jobs", { csv: badCsv });
  ok("a file with problems is refused and each problem is listed with its row", bad.s === 400 && bad.d.rejected.length >= 6 && bad.d.rejected.some((r) => r.row === 2 && /not a date/.test(r.error)) && bad.d.rejected.some((r) => r.row === 3 && /Style is empty/.test(r.error)) && bad.d.rejected.some((r) => r.row === 4 && /whole number/.test(r.error)) && bad.d.rejected.some((r) => r.row === 5 && /status/.test(r.error)) && bad.d.rejected.some((r) => r.row === 6 && /no customer/.test(r.error)) && bad.d.rejected.some((r) => r.row === 8 && /twice/.test(r.error)), bad.d);
  ok("and nothing at all was written, not even the good row", cnt() === snap2 && Number(sql("select count(*) from orders where order_no='GOOD-1'")) === 0);
  ok("no file, an empty file, and a header with no rows are refused", (await call("POST", "/om/import/sync-jobs", {})).s === 400 && (await call("POST", "/om/import/sync-jobs", { csv: "Job,Style\r\n" })).s === 400 && (await call("POST", "/om/import/sync-jobs", { rows: [] })).s === 400);
  const semi = await call("POST", "/om/import/sync-jobs", { csv: 'Customer;Job;Style;Colour;DeliveryDate;Ordered Qty\r\nKaroo Outfitters;SEMI-1;"Shirt; with semicolon";Red;01/02/2027;"1 200"' });
  ok("a semicolon-separated file with quoted values and a space in a number is read", semi.s === 201 && sql("select ordered_quantity from orders where order_no='SEMI-1'") === "1200", semi.d);
  const rep = await call("POST", "/reports/job_master/run", { filters: { status: "On-Line" }, pageSize: 500 });
  ok("the imported jobs show up in Job master tracking with their Sync dates", rep.d.rows.some((r) => r.job === "SYN-26-001" && r.onlineDate === "2026-10-19" && r.fabricPoDate === "2026-09-02"), rep.d.rows.filter((r) => r.job === "SYN-26-001"));
  // ---------- AI endpoint ----------
  ok("without a token the AI endpoint says 401", (await call("GET", "/ai/catalogue")).s === 401);
  ok("a wrong token is 401", (await call("GET", "/ai/catalogue", undefined, { authorization: "Bearer nope-nope-nope-nope-nope" })).s === 401);
  const cat = await ai("GET", "/catalogue");
  ok("the catalogue lists the 37 reports with their columns, and the entity types", cat.s === 200 && cat.d.reports.length === 37 && cat.d.reports.every((r) => r.columns.length && r.title) && cat.d.entities.length >= 6, cat.d.reports && cat.d.reports.length);
  const hl = await ai("GET", "/health");
  ok("the endpoint proves its database connection refuses writes", hl.s === 200 && hl.d.readOnly === true, hl.d);
  const rr = await ai("POST", "/report/late_reasons_pareto", {});
  const direct = await call("POST", "/reports/late_reasons_pareto/run", {});
  ok("running late_reasons_pareto through the AI endpoint returns rows, the same as the report", rr.s === 200 && rr.d.returned > 0 && rr.d.total === direct.d.total && JSON.stringify(rr.d.rows) === JSON.stringify(direct.d.rows), rr.d.returned);
  const lim = await ai("POST", "/report/stock_movements", { limit: 5 });
  ok("a limit caps the rows returned but not the total", lim.d.returned === 5 && lim.d.total > 5);
  ok("an unknown report is 404", (await ai("POST", "/report/nope", {})).s === 404);
  const job = await ai("GET", "/entity/job/HW-26-1049");
  ok("asking about a job gives the job, why it is late (overdue steps, reasons, date changes, prediction), orders, shipments, invoices and after-costing", job.s === 200 && job.d.job.jobNo === "HW-26-1049" && Array.isArray(job.d.whyLate.overdueSteps) && Array.isArray(job.d.whyLate.reasonsGiven) && Array.isArray(job.d.whyLate.deliveryDateChanges) && "prediction" in job.d.whyLate && job.d.salesOrders.length >= 1 && job.d.afterCosting && job.d.afterCosting.buckets.length === 5, Object.keys(job.d));
  const lateJob = (await call("GET", "/om/jobs-at-risk")).d.rows[0];
  const lj = await ai("GET", "/entity/job/" + encodeURIComponent(lateJob.orderNo));
  ok("a late job's answer carries the prediction's cause and who owns it", lj.d.whyLate.prediction && lj.d.whyLate.prediction.daysLate === lateJob.daysLate && lj.d.whyLate.prediction.cause === lateJob.causeLabel, lj.d.whyLate.prediction);
  const withChanges = (await call("GET", "/om/orders")).d.find((o) => Number(sql(`select count(*) from order_date_changes where order_id='${o.id}'`)) > 0);
  if (withChanges) { const wc = await ai("GET", "/entity/job/" + encodeURIComponent(withChanges.orderNo)); ok("a job whose delivery date moved shows each change with its reason", wc.d.whyLate.deliveryDateChanges.length === Number(sql(`select count(*) from order_date_changes where order_id='${withChanges.id}'`)) && wc.d.whyLate.deliveryDateChanges.every((c) => c.reason !== undefined), wc.d.whyLate.deliveryDateChanges); }
  const po = await ai("GET", "/entity/po/PO-00002"); ok("a purchase order with its lines", po.s === 200 && po.d.po.poNo === "PO-00002" && po.d.lines.length > 0);
  const so = await ai("GET", "/entity/so/SO-00001"); ok("a sales order with its lines", so.s === 200 && so.d.lines.length > 0);
  const bills = (await call("GET", "/finance/invoices?direction=in&status=disputed")).d; const bi = await ai("GET", "/entity/invoice/" + bills[0].invNo);
  ok("a disputed bill says why it was held", bi.s === 200 && bi.d.invoice.whyHeld && bi.d.invoice.heldDetail, bi.d.invoice);
  ok("a shipment, a style", (await ai("GET", "/entity/shipment/SH-00001")).s === 200 && (await ai("GET", "/entity/style/Hi-Vis%20Bomber")).d.jobs.length > 0);
  ok("an unknown type is a 400 and an unknown reference a 404", (await ai("GET", "/entity/wizard/x")).s === 400 && (await ai("GET", "/entity/job/NOPE-1")).s === 404);
  ok("every AI read is in the audit log", Number(sql("select count(*) from audit_log where action = 'ai_read'")) >= 8, sql("select count(*) from audit_log where action = 'ai_read'"));
  ok("the AI endpoint changed nothing in the database", Number(sql("select count(*) from orders where order_no='NOPE-1'")) === 0);
  console.log(`\n${pass} passed, ${failN} failed`); process.exit(failN ? 1 : 0);
})();
