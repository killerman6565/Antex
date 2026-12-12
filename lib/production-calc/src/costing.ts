// Costing maths shared by the server (after-costing) and checked against the Costing screen's own calculator (artifacts/fabric-wms/src/modules/costing/lib/calc.ts).
// Pure functions: no database, no clock.

const n = (v: unknown) => { const x = parseFloat(String(v === undefined || v === null ? "" : v)); return isFinite(x) ? x : 0; };
const round2 = (x: number) => Math.round(x * 100) / 100;

export type CostLineIn = { amount?: unknown; period?: string };
export type CostSettingsIn = { operators?: unknown; daysPerMonth?: unknown; hoursPerDay?: unknown; efficiency?: unknown; shortTimeDays?: unknown; costLines?: CostLineIn[] };
export type RowIn = { cost?: unknown; qty?: unknown };
export type ProposalIn = {
  units?: unknown; blocks?: Record<string, boolean>; fabricRows?: { costPerM?: unknown; rating?: unknown }[]; shrinkage?: unknown; freightUSD?: unknown; exchangeRate?: unknown; duty?: unknown;
  trimRows?: RowIn[]; outworkRows?: RowIn[]; packRows?: RowIn[]; patternTotal?: unknown; cmtRows?: { smv?: unknown }[]; rateOverride?: unknown; transportTotal?: unknown;
  rejectRate?: unknown; markup?: unknown; merchandiser?: unknown; financePct?: unknown;
};

export const lineMonthly = (l: CostLineIn) => (l.period === "annual" ? n(l.amount) / 12 : n(l.amount));
export const productiveMinutes = (s: CostSettingsIn) => n(s.operators) * Math.max(0, n(s.daysPerMonth) - n(s.shortTimeDays)) * n(s.hoursPerDay) * 60 * (n(s.efficiency) / 100);
export const monthlyCost = (s: CostSettingsIn) => (s.costLines || []).reduce((a, l) => a + lineMonthly(l), 0);
export function minuteRate(s: CostSettingsIn): number { const m = productiveMinutes(s); return m > 0 ? monthlyCost(s) / m : 0; }

export type CostBreakdown = { units: number; rate: number; smv: number; fabric: number; trims: number; outwork: number; packaging: number; pattern: number; cmt: number; transport: number; subtotal: number; reject: number; markup: number; totalCost: number; merch: number; finance: number; finalCost: number; orderValue: number };

// Per-unit cost of a proposal, bucket by bucket.
export function calcProposal(p: ProposalIn, s: CostSettingsIn): CostBreakdown {
  const b = p.blocks || {};
  const units = Math.max(1, n(p.units));
  const sumRows = (rows: RowIn[] | undefined) => (rows || []).reduce((a, r) => a + n(r.cost) * (r.qty === "" || r.qty === undefined ? 1 : n(r.qty)), 0);
  const fabBase = b.fabric ? (p.fabricRows || []).reduce((a, r) => a + n(r.costPerM) * n(r.rating), 0) : 0;
  const fabric = fabBase + fabBase * (n(p.shrinkage) / 100) + (b.fabric ? (n(p.freightUSD) * n(p.exchangeRate)) / units : 0) + (b.fabric ? n(p.duty) / units : 0);
  const trims = b.trims ? sumRows(p.trimRows) : 0;
  const outwork = b.outwork ? sumRows(p.outworkRows) : 0;
  const packaging = b.packaging ? sumRows(p.packRows) : 0;
  const pattern = b.pattern ? n(p.patternTotal) / units : 0;
  const rate = p.rateOverride !== "" && p.rateOverride !== undefined ? n(p.rateOverride) : minuteRate(s);
  const smv = (p.cmtRows || []).reduce((a, r) => a + n(r.smv), 0);
  const cmt = b.cmt ? smv * rate : 0;
  const transport = b.transport ? n(p.transportTotal) / units : 0;
  const subtotal = fabric + trims + outwork + packaging + pattern + cmt + transport;
  const reject = subtotal * (n(p.rejectRate) / 100), markup = subtotal * (n(p.markup) / 100);
  const totalCost = subtotal + reject + markup;
  const merch = b.finance ? n(p.merchandiser) : 0, finance = b.finance ? totalCost * (n(p.financePct) / 100) : 0;
  const finalCost = totalCost + merch + finance;
  return { units, rate, smv, fabric, trims, outwork, packaging, pattern, cmt, transport, subtotal, reject, markup, totalCost, merch, finance, finalCost, orderValue: finalCost * units };
}

// ---------- after-costing: costed against actual ----------
export type BucketKey = "fabric" | "trims" | "cmt" | "other" | "rejects";
export const BUCKET_LABEL: Record<BucketKey, string> = { fabric: "Fabric", trims: "Trims and labels", cmt: "CMT (sewing)", other: "Outwork, packaging and other", rejects: "Rejects and recuts" };

export type CauseInput = {
  // fabric and trims: what was costed and what was used, per the quantity and the price
  costedQty?: number | null; actualQty?: number | null; costedPrice?: number | null; actualPrice?: number | null;
  // CMT: standard minutes, minutes actually worked, the rate, and the lost minutes with their top reason
  stdMinutes?: number | null; actualMinutes?: number | null; rate?: number | null; lostMinutes?: number | null; topLostReason?: string; contractor?: boolean;
  // rejects: recut cost already counted; the costed allowance
  recutCost?: number | null;
};
export type BucketVariance = { bucket: BucketKey; label: string; costed: number; actual: number | null; variance: number | null; variancePct: number | null; cause: string; causeKind: string; captured: boolean };

// variance = costed less actual: positive is under cost (good), negative is over. A bucket with no actual yet is shown as such, not as a saving.
export function bucketVariance(bucket: BucketKey, costed: number, actual: number | null, c: CauseInput = {}): BucketVariance {
  const label = BUCKET_LABEL[bucket];
  if (actual === null || actual === undefined) return { bucket, label, costed: round2(costed), actual: null, variance: null, variancePct: null, cause: "No actual captured yet", causeKind: "none", captured: false };
  const variance = round2(costed - actual);
  const variancePct = costed > 0 ? Math.round(((costed - actual) / costed) * 1000) / 10 : null;
  let cause = "", causeKind = "";
  if (Math.abs(variance) < 0.005) { cause = "On costing"; causeKind = "none"; }
  else if ((bucket === "fabric" || bucket === "trims") && c.costedQty != null && c.actualQty != null && c.costedPrice != null && c.actualPrice != null) {
    // quantity variance at the costed price, price variance on the quantity actually used
    const qtyVar = (c.costedQty - c.actualQty) * c.costedPrice, priceVar = (c.costedPrice - c.actualPrice) * c.actualQty;
    if (Math.abs(qtyVar) >= Math.abs(priceVar)) { causeKind = "quantity"; cause = c.actualQty > c.costedQty ? `Used more than costed: ${round2(c.actualQty)} against ${round2(c.costedQty)}` : `Used less than costed: ${round2(c.actualQty)} against ${round2(c.costedQty)}`; }
    else { causeKind = "price"; cause = c.actualPrice > c.costedPrice ? `Paid more than costed: ${round2(c.actualPrice)} a unit against ${round2(c.costedPrice)}` : `Paid less than costed: ${round2(c.actualPrice)} a unit against ${round2(c.costedPrice)}`; }
  } else if (bucket === "cmt" && c.contractor) { causeKind = "contractor"; cause = variance < 0 ? "Contractor billed more than the costed minutes at our rate" : "Contractor billed less than the costed minutes at our rate"; }
  else if (bucket === "cmt" && c.stdMinutes != null && c.actualMinutes != null) {
    const over = c.actualMinutes - c.stdMinutes;
    causeKind = "efficiency";
    cause = over > 0 ? `${Math.round(over)} minutes over standard (${Math.round(c.actualMinutes)} worked for ${Math.round(c.stdMinutes)} earned)` + (c.lostMinutes && c.lostMinutes > 0 ? `; ${Math.round(c.lostMinutes)} lost, mostly ${c.topLostReason || "unrecorded"}` : "") : `${Math.round(-over)} minutes under standard`;
  } else if (bucket === "rejects") { causeKind = "quality"; cause = c.recutCost && c.recutCost > 0 ? "Recuts after faults found" : "Rejects"; }
  else { causeKind = "other"; cause = variance < 0 ? "Spent more than costed" : "Spent less than costed"; }
  return { bucket, label, costed: round2(costed), actual: round2(actual), variance, variancePct, cause, causeKind, captured: true };
}
