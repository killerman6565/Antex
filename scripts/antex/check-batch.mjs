// Several reads in one request: the same answers as one at a time, and nothing sent twice.
// AX_API=http://127.0.0.1:PORT AX_THROWAWAY=1 node scripts/antex/check-batch.mjs   (a throwaway database)
import http from "node:http";
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
if (!process.env.AX_THROWAWAY) { console.log("FAIL run this only against a throwaway database (AX_THROWAWAY=1)"); process.exit(1); }
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const get = async (p, headers) => { const r = await fetch(B + p, { headers }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j, n: t.length, h: r.headers }; };
// plain http, as a browser revalidating would ask: fetch() adds "no-cache" of its own when told If-None-Match, which hides the 304
// (and the same Accept-Encoding as fetch, because a compressed reply has its own tag)
const revalidate = (p, tag) => new Promise((done, no) => { http.get(B + p, { headers: { "If-None-Match": tag, "Accept-Encoding": "gzip, deflate" } }, (r) => { let n = 0; r.on("data", (d) => (n += d.length)); r.on("end", () => done({ s: r.statusCode, n })); }).on("error", no); });
const enc = (list, held = []) => "/batch?" + list.map((p) => "p=" + encodeURIComponent(p)).join("&") + "&h=" + list.map((_, i) => held[i] || "").join(",");

const paths = ["/lookups", "/orders?status=open&limit=5000&parts=1", "/floor/machines?dept=knitting", "/settings", "/dispatch?limit=60", "/products/nothing-like-this"];
const one = await Promise.all(paths.map((p) => get(p)));
const all = await get(enc(paths));
check("each part is what the same read gives on its own", all.s === 200 && paths.slice(0, 5).every((_, i) => all.j[i].s === 200 && JSON.stringify(all.j[i].b) === JSON.stringify(one[i].j)), String(all.n) + " bytes");
check("a part that fails on its own fails the same way here", all.j[5].s === one[5].s && all.j[5].s === 404, all.j[5].s + " " + one[5].s);
const again = await get(enc(paths, all.j.map((x) => x.h || "")));
check("asked again, unchanged parts come back empty", again.j.slice(0, 5).every((x) => x.s === 304 && x.b === undefined) && again.n < 600, again.n + " bytes against " + all.n);
const code = one[1].j[0];
check("the orders list carries each department's metres, so no call per department is needed", code && code.byDept && Object.values(code.byDept).every((v) => v.length === 2), JSON.stringify(code?.byDept));
check("a read on its own may be kept if the browser asks first", /no-cache/.test(one[0].h.get("cache-control") || "") && !/no-store/.test(one[0].h.get("cache-control") || ""), one[0].h.get("cache-control"));
const fresh = await get("/floor/machines?dept=knitting");
const same = await revalidate("/floor/machines?dept=knitting", fresh.h.get("etag"));
check("and then an unchanged one is answered 304", same.s === 304 && same.n === 0, same.s + ", " + fresh.h.get("etag") + " " + (await get("/floor/machines?dept=knitting")).h.get("etag"));
for (const [name, q] of [["nothing", "/batch"], ["another batch", enc(["/batch?p=/lookups"])], ["another site", enc(["//example.com/x"])], ["too many", enc(Array(25).fill("/lookups"))]]) check("refused: " + name, (await get(q)).s === 400);
const file = await get(enc(["/admin/export/orders.csv", "/lookups"]));
check("a file download is not read this way", file.s === 200 && file.j[0].s === 400 && file.j[1].s === 200, file.j[0]?.s + " " + file.j[1]?.s);
