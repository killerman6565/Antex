export type Row = { id: string; item: string; cost: string; qty: string };
export type FabricRow = { id: string; desc: string; costPerM: string; rating: string };
export type CmtRow = { id: string; op: string; smv: string };
export type CostLine = { id: string; name: string; amount: string; group?: string; period?: "monthly" | "annual" };
export type Garment = { id: string; name: string; smv: string; price: string };

export const BLOCKS: { key: string; label: string }[] = [
  { key: "fabric", label: "Fabric" },
  { key: "trims", label: "Trims and labels" },
  { key: "outwork", label: "Outwork" },
  { key: "packaging", label: "Packaging" },
  { key: "pattern", label: "Pattern and markers" },
  { key: "cmt", label: "CMT (sewing)" },
  { key: "transport", label: "Transport" },
  { key: "finance", label: "Merchandiser and finance" },
];

export type CostSettings = {
  operators: string;
  daysPerMonth: string;
  hoursPerDay: string;
  efficiency: string;
  costLines: CostLine[];
  fyLabel: string;
  hoursPerWeek: string;
  weekdaysInYear: string;
  publicHolidays: string;
  shutdownDays: string;
  shortTimeDays: string;
  garments: Garment[];
  rejectRate: string;
  markup: string;
  merchandiser: string;
  financePct: string;
  validityDays: string;
  terms: string;
};

const L = (id: string, name: string, group: string): CostLine => ({ id, name, amount: "", group, period: "monthly" });
export const COST_GROUPS = ["Salaries and wages", "Rental", "Utilities", "Overheads"];
export const DEFAULT_LINES: CostLine[] = [
  L("l1", "Direct labour wages", "Salaries and wages"),
  L("l2", "Indirect labour and supervision", "Salaries and wages"),
  L("l3", "Rent and rates", "Rental"),
  L("l4", "Utilities", "Utilities"),
  L("l5", "Maintenance and spares", "Overheads"),
  L("l6", "Admin and other overheads", "Overheads"),
  L("o1", "Accounting fees", "Overheads"),
  L("o2", "Bank charges", "Overheads"),
  L("o3", "Advertising and marketing", "Overheads"),
  L("o4", "Depreciation", "Overheads"),
  L("o5", "Courier services", "Overheads"),
  L("o6", "Insurance", "Overheads"),
  L("o7", "Entertainment", "Overheads"),
  L("o8", "Health and safety", "Overheads"),
  L("o9", "Motor vehicle expenses", "Overheads"),
  L("o10", "Printing and stationery", "Overheads"),
  L("o11", "Office expenses", "Overheads"),
  L("o12", "Security services", "Overheads"),
  L("o13", "Dues and subscriptions", "Overheads"),
  L("o14", "Telephone and IT", "Overheads"),
  L("o15", "Travel and subsistence", "Overheads"),
  L("w1", "Waste removal", "Overheads"),
];

export const DEFAULT_SETTINGS: CostSettings = {
  operators: "",
  daysPerMonth: "21",
  hoursPerDay: "8",
  efficiency: "60",
  costLines: DEFAULT_LINES,
  fyLabel: "",
  hoursPerWeek: "40",
  weekdaysInYear: "260",
  publicHolidays: "12",
  shutdownDays: "16",
  shortTimeDays: "0",
  garments: [],
  rejectRate: "2",
  markup: "10",
  merchandiser: "0",
  financePct: "0",
  validityDays: "30",
  terms: "Prices are in ZAR, excluding VAT.",
};

export type ProposalPhoto = { objectPath: string; caption: string; cover: boolean };

export type Proposal = {
  id: string;
  customer: string;
  style: string;
  garmentType: string;
  colour: string;
  sizeRange: string;
  units: string;
  dueDate: string;
  status: string;
  paymentTerms: string;
  validityDays: string;
  blocks: Record<string, boolean>;
  fabricRows: FabricRow[];
  shrinkage: string;
  freightUSD: string;
  exchangeRate: string;
  duty: string;
  trimRows: Row[];
  outworkRows: Row[];
  packRows: Row[];
  patternTotal: string;
  cmtRows: CmtRow[];
  rateOverride: string;
  transportTotal: string;
  rejectRate: string;
  markup: string;
  merchandiser: string;
  financePct: string;
  notes: string;
  showInternal: boolean;
  createdAt: string;
  updatedAt: string;
  finalCost?: number;
  totalValue?: number;
  pushedOrderId?: number | string;
  pushedAt?: string;
  photos?: ProposalPhoto[];
};

export const inp = "h-8 w-full rounded border border-gray-300 bg-white px-2 text-sm";
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const n = (v: unknown) => {
  const x = parseFloat(String(v === undefined || v === null ? "" : v));
  return isFinite(x) ? x : 0;
};

export function productiveMinutes(s: CostSettings) {
  const days = Math.max(0, n(s.daysPerMonth) - n(s.shortTimeDays));
  return n(s.operators) * days * n(s.hoursPerDay) * 60 * (n(s.efficiency) / 100);
}
export function monthlyCost(s: CostSettings) {
  return s.costLines.reduce((a, l) => a + lineMonthly(l), 0);
}
export function minuteRate(s: CostSettings) {
  const m = productiveMinutes(s);
  return m > 0 ? monthlyCost(s) / m : 0;
}

export function newProposal(s: CostSettings): Proposal {
  const now = new Date().toISOString();
  const blocks: Record<string, boolean> = {};
  BLOCKS.forEach((b) => {
    blocks[b.key] = true;
  });
  return {
    id: uid(),
    customer: "",
    style: "",
    garmentType: "",
    colour: "",
    sizeRange: "",
    units: "1000",
    dueDate: "",
    status: "Draft",
    paymentTerms: "30 days",
    validityDays: s.validityDays || "30",
    blocks,
    fabricRows: [{ id: uid(), desc: "Body fabric", costPerM: "", rating: "" }],
    shrinkage: "0",
    freightUSD: "0",
    exchangeRate: "0",
    duty: "0",
    trimRows: [],
    outworkRows: [],
    packRows: [],
    patternTotal: "0",
    cmtRows: [{ id: uid(), op: "Total garment SMV", smv: "" }],
    rateOverride: "",
    transportTotal: "0",
    rejectRate: s.rejectRate,
    markup: s.markup,
    merchandiser: s.merchandiser,
    financePct: s.financePct,
    notes: "",
    showInternal: false,
    createdAt: now,
    updatedAt: now,
  };
}

export function calc(p: Proposal, s: CostSettings) {
  const b = p.blocks || {};
  const units = Math.max(1, n(p.units));
  const sumRows = (rows: Row[]) => rows.reduce((a, r) => a + n(r.cost) * (r.qty === "" ? 1 : n(r.qty)), 0);
  const fabBase = b.fabric ? p.fabricRows.reduce((a, r) => a + n(r.costPerM) * n(r.rating), 0) : 0;
  const shrink = fabBase * (n(p.shrinkage) / 100);
  const freight = b.fabric ? (n(p.freightUSD) * n(p.exchangeRate)) / units : 0;
  const duty = b.fabric ? n(p.duty) / units : 0;
  const fabric = fabBase + shrink + freight + duty;
  const trims = b.trims ? sumRows(p.trimRows) : 0;
  const outwork = b.outwork ? sumRows(p.outworkRows) : 0;
  const packaging = b.packaging ? sumRows(p.packRows) : 0;
  const pattern = b.pattern ? n(p.patternTotal) / units : 0;
  const rate = p.rateOverride !== "" ? n(p.rateOverride) : minuteRate(s);
  const smv = p.cmtRows.reduce((a, r) => a + n(r.smv), 0);
  const cmt = b.cmt ? smv * rate : 0;
  const transport = b.transport ? n(p.transportTotal) / units : 0;
  const subtotal = fabric + trims + outwork + packaging + pattern + cmt + transport;
  const reject = subtotal * (n(p.rejectRate) / 100);
  const markup = subtotal * (n(p.markup) / 100);
  const totalCost = subtotal + reject + markup;
  const merch = b.finance ? n(p.merchandiser) : 0;
  const finance = b.finance ? totalCost * (n(p.financePct) / 100) : 0;
  const finalCost = totalCost + merch + finance;
  return { units, rate, smv, fabric, trims, outwork, packaging, pattern, cmt, transport, subtotal, reject, markup, totalCost, merch, finance, finalCost, orderValue: finalCost * units };
}

export const fmtR = (v: number) =>
  "R " + (isFinite(v) ? v : 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const pad = (x: number) => (x < 10 ? "0" + x : String(x));
export const fmtDate = (d: Date) => pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear();

export function lineMonthly(l: CostLine) {
  const a = n(l.amount);
  return l.period === "annual" ? a / 12 : a;
}
export function groupOf(l: CostLine): string {
  if (l.group && COST_GROUPS.includes(l.group)) return l.group;
  const x = l.name.toLowerCase();
  if (/wage|salar|labour|supervis/.test(x)) return COST_GROUPS[0];
  if (/rent/.test(x)) return COST_GROUPS[1];
  if (/utilit|electric|water/.test(x)) return COST_GROUPS[2];
  return COST_GROUPS[3];
}
export function groupMonthly(s: CostSettings, g: string) {
  return s.costLines.filter((l) => groupOf(l) === g).reduce((a, l) => a + lineMonthly(l), 0);
}
export function upgradeSettings(r: Partial<CostSettings>): CostSettings {
  const base = { ...DEFAULT_SETTINGS, ...r } as CostSettings;
  const have = new Set(base.costLines.map((l) => l.name.trim().toLowerCase()));
  const lines: CostLine[] = base.costLines.map((l) => ({ ...l, group: groupOf(l), period: l.period || "monthly" }));
  DEFAULT_LINES.forEach((d) => {
    if (!have.has(d.name.trim().toLowerCase())) lines.push({ ...d, id: uid() });
  });
  return { ...base, costLines: lines, garments: base.garments || [] };
}
export function workDaysPerYear(s: CostSettings) {
  return n(s.weekdaysInYear) - n(s.publicHolidays) - n(s.shutdownDays);
}
export function avgDaysPerMonth(s: CostSettings) {
  return workDaysPerYear(s) / 12;
}
export function dailyCost(s: CostSettings) {
  return minuteRate(s) * n(s.operators) * n(s.hoursPerDay) * 60 * (n(s.efficiency) / 100);
}
