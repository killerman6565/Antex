export type PlanRow = {
  po: string; line: string; start: string; priority: string; orderStatus: string;
  material: string; cutting: string; prep: string; trims: Record<string, string>;
};

const iso = (v: any) => {
  if (typeof v === "number" && v > 20000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(v ?? "").trim());
  return m ? m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0") : "";
};
const txt = (v: any) => (v === null || v === undefined ? "" : String(v).trim());
const headerRow = (g: any[][]) => g.findIndex((r) => r && txt(r[0]) === "Order Number");

/** Reads the Order Book and Trims Checklist sheets of the CMT production planning workbook. */
export function parsePlanningWorkbook(sheets: Record<string, any[][]>): PlanRow[] {
  const ob = sheets["Order Book"];
  if (!ob) throw new Error('The workbook has no "Order Book" sheet');
  const hi = headerRow(ob);
  if (hi < 0) throw new Error('The "Order Book" sheet has no "Order Number" column');
  const head = ob[hi].map(txt);
  const col = (n: string) => head.indexOf(n);
  const trims: Record<string, Record<string, string>> = {};
  const tc = sheets["Trims Checklist"];
  if (tc) {
    const ti = headerRow(tc);
    if (ti >= 0) {
      const th = tc[ti].map(txt);
      for (const r of tc.slice(ti + 1)) {
        const po = txt(r && r[0]);
        if (!/^\d+$/.test(po)) continue;
        const t: Record<string, string> = {};
        for (let c = 3; c < th.length; c++) if (th[c]) t[th[c]] = txt(r[c]);
        trims[po] = t;
      }
    }
  }
  const out: PlanRow[] = [];
  for (const r of ob.slice(hi + 1)) {
    const po = txt(r && r[col("Order Number")]);
    if (!/^\d+$/.test(po)) continue;
    out.push({
      po,
      line: txt(r[col("Line Allocation")]),
      start: iso(r[col("Start Date")]),
      priority: txt(r[col("Priority")]),
      orderStatus: txt(r[col("Order Status")]),
      material: txt(r[col("Material Ready")]),
      cutting: txt(r[col("Cutting Ready")]),
      prep: txt(r[col("Prep Ready")]),
      trims: trims[po] || {},
    });
  }
  return out;
}
