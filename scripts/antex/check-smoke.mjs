// End-to-end check against a running API with sample data loaded. Run: node scripts/antex/check-smoke.mjs (set AX_API to point elsewhere). It creates a few Sample-customer records.
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t.slice(0, 200); } return { s: r.status, j }; };
const show = (n, r, f) => console.log((r.s >= 400 ? "FAIL " : "ok   ") + r.s + " " + n + " " + (r.s >= 400 ? JSON.stringify(r.j).slice(0, 300) : (f ? f(r.j) : "")));
const only = process.argv[2];
let r;
r = await call("GET", "/lookups"); show("lookups", r, (j) => j.machines.length + " machines " + j.departments.length + " depts");
r = await call("GET", "/products?q=webbing&limit=3"); show("products", r, (j) => j.total + " found");
r = await call("GET", "/admin/sample/status"); show("sample status", r, (j) => JSON.stringify(j));
if (r.j.loaded === false) { r = await call("POST", "/admin/sample/load"); show("sample load", r, (j) => JSON.stringify(j)); }
r = await call("GET", "/orders"); show("orders", r, (j) => j.length + " orders; stages " + JSON.stringify(j.reduce((a, o) => (a[o.stage] = (a[o.stage] || 0) + 1, a), {})) + " risk " + JSON.stringify(j.reduce((a, o) => (a[o.risk] = (a[o.risk] || 0) + 1, a), {})));
const orders = r.j;
r = await call("GET", "/orders/" + orders[0].id); show("order detail", r, (j) => j.no + " lines " + j.lines.length + " jobs " + j.jobs.length + " units " + j.units.length);
r = await call("GET", "/plan/board"); show("board all", r, (j) => j.machines.length + " machines " + j.jobs.length + " jobs " + j.queue.length + " queue " + JSON.stringify(j.counts));
r = await call("GET", "/plan/board?dept=weaving"); show("board weaving", r, (j) => j.machines.length + " machines " + j.jobs.length + " jobs");
r = await call("GET", "/floor/machines?dept=weaving"); show("floor machines", r, (j) => j.length + " tiles " + JSON.stringify(j.reduce((a, o) => (a[o.state] = (a[o.state] || 0) + 1, a), {})));
for (const p of ["/reports/uptime", "/reports/lost-time", "/reports/rejects", "/reports/overproduction", "/reports/output", "/reports/heads", "/reports/rates", "/reports/value", "/home", "/tv?dept=weaving", "/finished/summary", "/packing/ready", "/dispatch", "/materials?show=stocked", "/materials/shortages", "/materials/capacity", "/units", "/admin/export"]) { r = await call("GET", p); show(p, r, (j) => JSON.stringify(j).slice(0, 160)); }
