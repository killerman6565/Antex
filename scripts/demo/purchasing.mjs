// Purchasing: vendors (fabric and trims), purchase orders raised from the requirements of jobs that have a bill of materials, some approved and issued,
// some received in full or in part, one past its due date, one still waiting for approval, and a delivery booked as an ASN. All names are fictional.
// Runs after mms (the fabric catalogue must exist so received metres become rolls with proper roll ids) and after plm (the BOMs).
import { get, post, put, step, log, isoOffset } from "./lib.mjs";
import { SUPPLIERS } from "./cast.mjs";

const S = "purchasing";
const TRIM_VENDORS = ["Southern Trims and Labels", "Durban Zips and Buttons"];

export async function seed() {
  if ((await get("/purchasing/pos")).length > 0) { log(S, "purchase orders already seeded, skipping"); return; }

  await step(S, "vendors (4 fabric, 2 trims)", async () => {
    for (const n of SUPPLIERS) await post("/purchasing/vendors", { name: n, kind: "fabric", leadDaysDefault: 21, contacts: [{ name: "Sales desk", email: "sales@example.test", phone: "021 555 0100", role: "Sales" }] });
    for (const n of TRIM_VENDORS) await post("/purchasing/vendors", { name: n, kind: "trim", leadDaysDefault: 10 });
  });
  const vendors = await get("/purchasing/vendors");
  const fabricVendors = vendors.filter((v) => v.kind === "fabric");
  const trimVendors = vendors.filter((v) => v.kind === "trim");

  const reqs = await get("/purchasing/requirements");
  const jobs = reqs.jobs.filter((j) => j.shortLines > 0).slice(0, 8);
  log(S, `     ${jobs.length} jobs with a bill of materials and something short`);

  const made = [];
  await step(S, "purchase orders raised from the requirements", async () => {
    let i = 0;
    for (const j of jobs) {
      const r = await get("/purchasing/requirements?orderId=" + j.orderId);
      for (const kind of ["fabric", "trim"]) {
        const lines = r.lines.filter((l) => l.kind === kind && l.short > 0).map((l) => ({ key: l.key, qty: Math.ceil(l.short), unitPrice: l.stdCost || (kind === "fabric" ? 55 : 2.4) }));
        if (!lines.length) continue;
        const vendor = kind === "fabric" ? fabricVendors[i % fabricVendors.length] : trimVendors[i % trimVendors.length];
        const po = await post("/purchasing/requirements/raise-po", { orderId: j.orderId, vendorId: vendor.id, lines, due: isoOffset(7 + (i % 4) * 5) });
        made.push({ po, kind, jobId: j.orderId, i });
      }
      i++;
    }
    log(S, `     ${made.length} purchase orders`);
  });

  // approval, issue, and what happens next
  await step(S, "approved and issued; one left waiting for approval", async () => {
    for (let k = 0; k < made.length; k++) {
      if (k === made.length - 1) continue; // the last one stays not approved
      const id = made[k].po.id;
      await post(`/purchasing/pos/${id}/approve`, { by: "Megan Fourie" });
      await post(`/purchasing/pos/${id}/issue`, {});
    }
  });

  await step(S, "goods received: two in full, one in part, one booked as an ASN, one past its due date", async () => {
    const fab = made.filter((m) => m.kind === "fabric").slice(0, -1);
    const tr = made.filter((m) => m.kind === "trim").slice(0, -1);
    const receive = async (m, fraction, extra = {}) => {
      const po = await get("/purchasing/pos/" + m.po.id);
      const lines = po.lines.map((l) => ({ lineId: l.id, qty: Math.max(1, Math.round(l.qtyOrdered * fraction * 100) / 100), rolls: m.kind === "fabric" ? 3 : undefined, lot: m.kind === "fabric" ? "LOT" + (100 + m.i * 7) : "BATCH" + (40 + m.i) }));
      return post(`/purchasing/pos/${m.po.id}/receive`, { dn: "DN" + (4000 + m.i * 13), receivedBy: "Sipho Dube", lines, ...extra });
    };
    if (fab[0]) await receive(fab[0], 1);
    if (fab[1]) await receive(fab[1], 0.55);
    if (tr[0]) await receive(tr[0], 1);
    if (tr[1]) await receive(tr[1], 1);
    if (fab[2]) await post(`/purchasing/pos/${fab[2].po.id}/asn`, { eta: isoOffset(4), etd: isoOffset(-9), vessel: "MSC Karoo", bay: "Bay 2", bookedFor: isoOffset(4) });
    if (fab[3]) await put(`/purchasing/pos/${fab[3].po.id}`, { due: isoOffset(-6), revisionReason: "Vendor promised an earlier date" });
  });

  await step(S, "a production purchase order (PPO) to a contractor, waiting for approval", async () => {
    const v = (await post("/purchasing/vendors", { name: "Overberg CMT Works", kind: "CMT", leadDaysDefault: 14 }));
    await post("/purchasing/pos", { kind: "product", vendorId: v.id, due: isoOffset(25), notes: "Make-up of golfers, cut work supplied", lines: [{ itemCode: "SVC-CMT-GOLFER", itemKind: "service", description: "CMT golfer make-up", qtyOrdered: 1200, uom: "each", unitPrice: 14.5 }] });
  });

  const sum = await get("/purchasing/pos");
  const by = {};
  for (const p of sum) by[p.status] = (by[p.status] || 0) + 1;
  log(S, "     " + Object.entries(by).map(([k, n]) => `${n} ${k.replace("_", " ")}`).join(", "));
}
