// The quality loop: receiving checks (trims and fabric, several suppliers and receivers, one failed), fabric roll inspections, supplier and contractor visits, and a customer return that opens its own
// non-conformance. Runs after purchasing, quality, fg and flow. All names are fictional.
import { get, post, put, step, log } from "./lib.mjs";
import { STAFF } from "./cast.mjs";

const S = "qualityloop";
export async function seed() {
  if ((await get("/quality/receiving")).length > 0) { log(S, "already seeded, skipping"); return; }
  const vendors = await get("/purchasing/vendors"); const jobs = (await get("/om/orders?scope=open")).slice(0, 4);
  if (vendors.length < 2) { log(S, "no vendors, skipping"); return; }
  const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  await step(S, "receiving checks", async () => {
    const rows = [
      [0, "trim", 500, 500, 20, 0, 0.4, STAFF[1]], [0, "trim", 300, 296, 20, 2, 0.6, STAFF[1]], [1, "fabric", 1200, 1200, 10, 0, 0.5, STAFF[0]], [1, "fabric", 800, 780, 10, 2, 1.5, STAFF[0]],
      [2 % vendors.length, "trim", 250, 250, 20, 4, 3, STAFF[1]], [0, "trim", 1000, 1000, 32, 1, 0.3, STAFF[2]], [1, "fabric", 600, 600, 10, 0, 0.7, STAFF[2]],
    ];
    let k = 0;
    for (const [vi, kind, dn, counted, sample, defects, hrsAgo, by] of rows) {
      await post("/quality/receiving", { kind, vendorId: vendors[vi].id, dnQty: dn, countedQty: counted, sampleSize: sample, defects, defectNote: defects > 3 ? "Zips stiff, several teeth missing" : defects ? "A few with loose threads" : "", orderId: jobs[k % jobs.length] ? jobs[k % jobs.length].id : null, receivedBy: by, arrivedAt: ago(hrsAgo + 24 * k), dnRef: "DN" + (4100 + k), by });
      k++;
    }
  });
  await step(S, "fabric roll inspections, supplier and contractor visits", async () => {
    for (const [i, pts, len] of [[0, 14, 60], [0, 22, 55], [1, 38, 58], [1, 30, 50]]) await post("/quality/roll-inspections", { vendorId: vendors[i].id, rollId: "R" + (900 + pts), points: pts, lengthM: len, widthCm: 150, shadeOk: pts < 35, certificate: i === 0, by: STAFF[3] });
    await post("/quality/visits", { vendorId: vendors[0].id, kind: "supplier", score: 4, defectsFound: 1, notes: "Visited the cutting room: clean, labelled, packing good.", by: STAFF[3] });
    await post("/quality/visits", { vendorId: vendors[1].id, kind: "supplier", score: 2, defectsFound: 6, notes: "Fabric stacked on the floor; inspection records not kept.", action: "Supplier to keep a roll inspection record and send it with each delivery", owner: STAFF[3], by: STAFF[3] });
    const contractors = vendors.filter((v) => v.kind === "contractor");
    for (const c of contractors.slice(0, 2)) await post("/quality/visits", { vendorId: c.id, kind: "contractor", score: 3, defectsFound: 4, notes: "Weekly quality visit: seams good, labels sewn crooked on two bundles.", by: STAFF[3] });
  });
}
