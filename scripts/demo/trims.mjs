// Trims: lots received without a PO, bins, minimum levels, requisitions made from jobs' bills of materials with trims issued (one in full, one in part),
// a return and a stock take with a difference. Runs after purchasing (which received trims against POs). All names are fictional.
import { get, post, put, step, log } from "./lib.mjs";

const S = "trims";

export async function seed() {
  if ((await get("/trims/requisitions")).length > 0) { log(S, "trims already seeded, skipping"); return; }

  await step(S, "trim lots received without a PO, in bins", async () => {
    const lots = [
      { itemCode: "PK-HANGTAG", name: "Hang tag", kind: "packaging", qty: 6000, location: "T-A1", unitCost: 0.35, lotNo: "HT-2611" },
      { itemCode: "PK-SIZESTICK", name: "Size sticker", kind: "packaging", qty: 20000, location: "T-A2", unitCost: 0.05, lotNo: "SS-2611" },
      { itemCode: "TR-ELAS25", name: "Elastic 25mm", kind: "trim", uom: "m", qty: 3000, location: "T-B1", unitCost: 3.2, lotNo: "EL-0925" },
    ];
    for (const l of lots) await post("/trims/receive", { ...l, note: "Customer supplied sample trims", by: "Sipho Dube" });
  });

  const stock = await get("/trims/stock");
  await step(S, "bins, minimum levels (some items set above what is on hand on purpose)", async () => {
    let i = 0, k = 0;
    for (const it of stock) {
      for (const l of it.lots) { if (!l.location) await post(`/trims/lots/${l.id}/relocate`, { location: "T-" + "ABCD"[i % 4] + (1 + (i % 3)) }); i++; }
      // most items sit comfortably above their minimum; every fifth is set above what is on hand so the screen has something to flag
      const low = it.onHand > 0 && k % 5 === 0; k++;
      await put(`/stock/items/${it.id}`, { minLevel: it.onHand > 0 ? Math.round(it.onHand * (low ? 1.5 : 0.3)) : null, reorderLevel: it.onHand > 0 ? Math.round(it.onHand * (low ? 2 : 0.5)) : null });
    }
  });

  const reqs = await get("/purchasing/requirements");
  const made = [];
  await step(S, "requisitions from jobs' bills of materials", async () => {
    for (const j of reqs.jobs.slice(0, 10)) {
      if (made.length >= 4) break;
      const r = await post("/trims/requisitions", { fromJob: true, orderId: j.orderId, allowancePct: 3, toLocation: "Line " + (1 + made.length) }, { allowFail: true });
      if (r.ok !== false && r.data === undefined) made.push(r); else if (r.ok) made.push(r.data);
    }
    log(S, `     ${made.length} requisitions`);
  });

  await step(S, "trims issued: one requisition in full, one in part; a return; a stock take with a difference", async () => {
    const issueAll = async (m, fraction) => {
      const d = await get("/trims/requisitions/" + m.id);
      const lines = d.lines.map((l) => { const avail = l.lots.reduce((a, x) => a + x.balance, 0); return { lineId: l.id, qty: Math.floor(Math.min(l.qtyRequired * fraction, avail)) }; }).filter((x) => x.qty > 0);
      if (lines.length) await post(`/trims/requisitions/${m.id}/issue`, { by: "Sipho Dube", allowOver: true, lines });
      return lines.length;
    };
    if (made[0]) log(S, `     ${made[0].reqNo}: ${await issueAll(made[0], 1)} lines issued in full`);
    if (made[1]) log(S, `     ${made[1].reqNo}: ${await issueAll(made[1], 0.5)} lines issued in part`);
    if (made[0]) {
      const d = await get("/trims/requisitions/" + made[0].id);
      const l = d.lines.find((x) => x.net > 20);
      if (l) await post(`/trims/requisitions/${made[0].id}/return`, { lineId: l.id, qty: 10, reason: "Not used", by: "Sipho Dube" });
    }
    const after = await get("/trims/stock");
    const lot = after.flatMap((i) => i.lots).find((l) => l.balance > 100);
    if (lot) await post(`/trims/lots/${lot.id}/stocktake`, { actual: lot.balance - 12, by: "Sipho Dube", note: "Count found 12 fewer than the system" });
  });

  const sh = await get("/trims/shortages?days=60");
  log(S, `     ${sh.rows.length} trim shortages against jobs due in 60 days`);
}
