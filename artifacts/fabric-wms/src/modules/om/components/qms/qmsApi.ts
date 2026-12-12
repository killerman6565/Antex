import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import { qFetch, useApprovalDecisions, useAuditFindings, useDcRejects, useQualityActions } from "@/modules/om/hooks/use-quality";
import { useOrders } from "@/modules/om/hooks/use-orders";

// ── Lists (Settings, Quality) ───────────────────────────────────────────────
export type Rec = { id: number; updatedBy?: string; updatedAt?: string; [field: string]: any };
export type RegisterKind = "kpis" | "reasons" | "checklists" | "meetings" | "agendas" | "dailylog";

export const recordsKey = (kind: string) => ["/api/quality/qms/records", kind];
export function useRecords(kind: RegisterKind) {
  return useQuery<Rec[]>({ queryKey: recordsKey(kind), queryFn: () => qFetch("GET", "/api/quality/qms/records/" + kind), staleTime: 15_000, retry: false });
}
export async function saveRecord(kind: RegisterKind, row: Record<string, any>, id?: number) {
  const body: Record<string, string> = {};
  for (const k of Object.keys(row)) if (k !== "id" && k !== "updatedBy" && k !== "updatedAt") body[k] = row[k] === undefined || row[k] === null ? "" : String(row[k]);
  return id ? qFetch("PUT", "/api/quality/qms/records/" + kind + "/" + id, body) : qFetch("POST", "/api/quality/qms/records/" + kind, body);
}
export const deleteRecord = (kind: RegisterKind, id: number) => qFetch("DELETE", "/api/quality/qms/records/" + kind + "/" + id);

export function useReasonCodes(): string[] {
  const { data } = useRecords("reasons");
  return useMemo(() => (data || []).map((r) => r.reason).filter(Boolean), [data]);
}

// The people who own a KPI: the owners already named on the list.
export function usePeople(): string[] {
  const { data } = useRecords("kpis");
  return useMemo(() => Array.from(new Set((data || []).map((k) => String(k.owner || "").trim()).filter(Boolean))).sort(), [data]);
}

// ── Inspections ─────────────────────────────────────────────────────────────
export type FormKey = "inline" | "eol" | "embell" | "finishing" | "final" | "packing" | "checklist";
export type FormDef = { key: FormKey; name: string; cp: string; type: "tally" | "aql" | "packing" | "checklist"; blurb: string };
// cp is the control point of the quality workbook the form belongs to: kept on the record for reference, not shown.
export const FORMS: FormDef[] = [
  { key: "inline", name: "In-line check", cp: "CP-26", type: "tally", blurb: "Pieces checked at a critical operation while the line runs, with the defects found." },
  { key: "eol", name: "End-of-line inspection", cp: "CP-27", type: "tally", blurb: "Finished sewn garments checked before they leave the line (the 9-point checklist)." },
  { key: "embell", name: "Print and embroidery check", cp: "CP-32", type: "tally", blurb: "Heat transfer and embroidery: placement, colour and quality, with the defects logged." },
  { key: "finishing", name: "Pressing and finishing check", cp: "CP-35", type: "tally", blurb: "Trimming, cleaning and pressing." },
  { key: "final", name: "Final inspection (AQL)", cp: "CP-37", type: "aql", blurb: "A sample from the lot checked to the AQL plan, with a pass or fail decided by the numbers." },
  { key: "packing", name: "Packing check (four signatures)", cp: "CP-40", type: "packing", blurb: "Packer, first checker, final checker and team leader, each a different person." },
  { key: "checklist", name: "Tick-sheet or audit", cp: "", type: "checklist", blurb: "First-off, line start, pre-submission, pattern and marker, carton quantity, and the internal audit sheets." },
];
export const formDef = (k: string) => FORMS.find((f) => f.key === k);

export type Defect = { code: string; severity: "Minor" | "Major" | "Critical"; qty: number };
export type CheckItem = { item: string; result: "ok" | "fail" | "na" };
export type Sig = { role: string; name: string };
export type Aql = { lot: number; code: string; sample: number; majorAql: number; minorAql: number; acMajor: number; acMinor: number; majors: number; minors: number };
export type Inspection = {
  id?: number;
  form: FormKey;
  formName: string;
  checklistKey?: string;
  cp: string;
  day: string;
  orderId: string;
  orderNo: string;
  client: string;
  style: string;
  line: string;
  operation?: string;
  checked: number;
  defective: number;
  defects: Defect[];
  checklist: CheckItem[];
  aql?: Aql;
  signatures: Sig[];
  result: "Pass" | "Fail" | "Hold";
  disposition: string;
  notes: string;
  inspector: string;
  ncId?: number;
  createdBy?: string;
  createdAt?: string;
};

export const INSPECTIONS_KEY = ["/api/quality/qms/inspections"];
export function useInspections(days = 365) {
  return useQuery<Inspection[]>({ queryKey: [...INSPECTIONS_KEY, days], queryFn: () => qFetch("GET", "/api/quality/qms/inspections?days=" + days), staleTime: 15_000, retry: false });
}
// Every inspection of one order, whatever its age. Used on the critical path.
export function useOrderInspections(orderId: string) {
  return useQuery<Inspection[]>({ queryKey: [...INSPECTIONS_KEY, "order", orderId], queryFn: () => qFetch("GET", "/api/quality/qms/inspections?orderId=" + encodeURIComponent(orderId)), enabled: !!orderId, staleTime: 15_000, retry: false });
}
export function useRefreshQms() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: INSPECTIONS_KEY });
    qc.invalidateQueries({ queryKey: ["/api/quality/actions"] });
  };
}

// The stage a control point belongs to, for non-conformances raised from a form (the names the register uses).
export function stageOfCp(cp: string): string {
  const m = String(cp).match(/^(CP|NEW)-(\d+)$/);
  if (!m) return "Other";
  const n = parseInt(m[2], 10);
  if (m[1] === "NEW") return n <= 3 ? "Inbound and pre-production" : n <= 5 ? "Production" : "System-wide";
  if (n <= 23 || (n >= 31 && n <= 34)) return "Inbound and pre-production";
  if (n <= 30 || n === 35 || n === 36) return "Production";
  if (n <= 41) return "Dispatch";
  return "DC";
}

// ── AQL ─────────────────────────────────────────────────────────────────────
// ISO 2859-1 (the same as ANSI Z1.4): single sampling, normal inspection, general inspection level II. Only the two levels on the
// customer audit form (major 2.5, minor 4.0) are built in. The level and the AQLs are confirmed against the customer's QA SOP, and
// every number can be overtyped on the form.
const LEVEL_II: [number, string][] = [[8, "A"], [15, "B"], [25, "C"], [50, "D"], [90, "E"], [150, "F"], [280, "G"], [500, "H"], [1200, "J"], [3200, "K"], [10000, "L"], [35000, "M"], [150000, "N"], [500000, "P"], [Infinity, "Q"]];
const SAMPLE_OF: Record<string, number> = { A: 2, B: 3, C: 5, D: 8, E: 13, F: 20, G: 32, H: 50, J: 80, K: 125, L: 200, M: 315, N: 500, P: 800, Q: 1250 };
const PLAN: Record<number, [number, number][]> = {
  2.5: [[13, 0], [20, 1], [32, 2], [50, 3], [80, 5], [125, 7], [200, 10], [315, 14], [500, 21]],
  4: [[8, 0], [13, 1], [20, 2], [32, 3], [50, 5], [80, 7], [125, 10], [200, 14], [315, 21]],
};
export const AQL_CHOICES = [2.5, 4];

export function aqlPlan(lot: number, aql: number): { code: string; sample: number; ac: number } {
  const row = LEVEL_II.find(([max]) => lot <= max) || LEVEL_II[LEVEL_II.length - 1];
  const code = row[1];
  const want = SAMPLE_OF[code];
  const plan = PLAN[aql] || PLAN[4];
  let pick = plan.find(([n]) => n === want);
  if (!pick) pick = want < plan[0][0] ? plan[0] : plan[plan.length - 1];
  return { code, sample: Math.min(pick[0], Math.max(lot, 0)), ac: pick[1] };
}

export function newAql(lot: number, majorAql = 2.5, minorAql = 4): Aql {
  const mj = aqlPlan(lot, majorAql);
  const mn = aqlPlan(lot, minorAql);
  // One sample for the whole inspection: the larger of the two plans. Each AQL's accept number is read at that sample size.
  const sample = Math.max(mj.sample, mn.sample);
  const acAt = (aql: number, own: number) => {
    const plan = PLAN[aql] || PLAN[4];
    const hit = [...plan].reverse().find(([n]) => n <= sample);
    return sample === own || !hit ? own : hit[1];
  };
  return { lot, code: mj.code, sample, majorAql, minorAql, acMajor: acAt(majorAql, mj.ac), acMinor: acAt(minorAql, mn.ac), majors: 0, minors: 0 };
}

// ── Live figures ────────────────────────────────────────────────────────────
export const iso = (d: Date) => format(d, "yyyy-MM-dd");
export const dmy = (s?: string) => {
  const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[3] + "/" + m[2] + "/" + m[1] : String(s || "");
};

export type Live = { value: number | null; n: number; text: string };
// A date from the fabric stores (day/month/year, sometimes with a time) or an ISO date, as year-month-day. Empty if it is neither.
const mmsDay = (d: unknown): string => {
  const s = String(d || "");
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : "";
};
const rateOf = (pass: number, n: number): number | null => (n > 0 ? Math.round((pass / n) * 1000) / 10 : null);
const get = (url: string) => fetch(url, { credentials: "include" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

export type RobotQuality = { days: number; rejects: number; reworks: number; shortage: number; units: number };
// What the lines scrapped and reworked in the last 30 days, and the units made on those days (from the production scoreboard).
export function useRobotQuality() {
  return useQuery<RobotQuality | null>({ queryKey: ["/api/robot/quality/summary", 30], queryFn: () => get("/api/robot/quality/summary?days=30"), staleTime: 60_000, retry: false });
}

// The average price the factory is paid per garment (Settings > garments), the starting point for putting a rand value on poor quality.
export function useAveragePrice() {
  return useQuery<number>({
    queryKey: ["/api/ref", "avg-price"],
    queryFn: async () => {
      const j = await get("/api/ref");
      const p = ((j && j.garments) || []).map((g: any) => parseFloat(g.price)).filter((x: number) => Number.isFinite(x) && x > 0);
      return p.length ? Math.round((p.reduce((a: number, b: number) => a + b, 0) / p.length) * 100) / 100 : 0;
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

// The KPIs the app works out by itself, each with the period it covers. The ones that read another app (the production scoreboard, the
// fabric stores) say so until that app has data. Anything without a source shows "no data source yet" on the dashboard.
export function useLiveKpis(): { live: Record<string, Live>; ready: boolean } {
  const { decisions, ready } = useApprovalDecisions();
  const { data: orders = [] } = useOrders();
  const { data: rejects = [] } = useDcRejects();
  const { data: findings = [] } = useAuditFindings();
  const { data: actions = [] } = useQualityActions();
  const { data: inspections = [] } = useInspections(120);
  const { data: robot } = useRobotQuality();
  const { data: jobs } = useQuery<any[] | null>({ queryKey: ["/api/jobs", "qms"], queryFn: () => get("/api/jobs"), staleTime: 60_000, retry: false });
  const { data: receivings } = useQuery<any[] | null>({ queryKey: ["/api/receivings", "qms"], queryFn: () => get("/api/receivings"), staleTime: 60_000, retry: false });
  const { data: discrepancies } = useQuery<any[] | null>({ queryKey: ["/api/discrepancies", "qms"], queryFn: () => get("/api/discrepancies"), staleTime: 60_000, retry: false });
  const live = useMemo(() => {
    const d90 = iso(addDays(new Date(), -90));
    const d30 = iso(addDays(new Date(), -30));
    const today = iso(new Date());
    const out: Record<string, Live> = {};
    for (const [key, st] of [["fit", "Fit"], ["pps", "PPS"]] as const) {
      const l = decisions.filter((x) => x.stage === st && x.date >= d90);
      const pass = l.filter((x) => x.passed).length;
      out[key] = { value: rateOf(pass, l.length), n: l.length, text: pass + " of " + l.length + " approved, last 90 days" };
    }
    const sent = (orders as any[]).filter((o) => o.status === "Dispatched" && o.dispatchedDate && String(o.dispatchedDate).slice(0, 10) >= d90).reduce((s, o) => s + (Number(o.dispatchedQuantity) || 0), 0);
    const rej = rejects.filter((r) => r.day >= d90).reduce((s, r) => s + r.qty, 0);
    out.dc = { value: sent ? Math.round((rej / sent) * 1000) / 10 : null, n: sent, text: rej + " rejected of " + sent + " dispatched, last 90 days" };

    // The production scoreboard: units made, scrapped and reworked, on the days the lines entered them.
    if (robot && robot.days > 0 && robot.units > 0) {
      out.reject = { value: rateOf(robot.rejects, robot.units), n: robot.units, text: robot.rejects + " scrapped of " + robot.units + " made, " + robot.days + " days in the last 30" };
      out.rework = { value: rateOf(robot.reworks, robot.units), n: robot.units, text: robot.reworks + " reworked of " + robot.units + " made, " + robot.days + " days in the last 30" };
    } else {
      for (const k of ["reject", "rework"]) out[k] = { value: null, n: 0, text: "no daily rejects or reworks entered on the production scoreboard yet" };
    }

    // Shortage is an in-full measure: what was ordered less what was dispatched, on orders dispatched in the period.
    const done = (orders as any[]).filter((o) => o.status === "Dispatched" && o.dispatchedDate && String(o.dispatchedDate).slice(0, 10) >= d90);
    const short = done.reduce((s, o) => s + Math.max(0, (Number(o.orderedQuantity) || 0) - (Number(o.dispatchedQuantity) || 0)), 0);
    out.shortage = { value: done.length ? short : null, n: done.length, text: short + " units short on " + done.filter((o) => (Number(o.dispatchedQuantity) || 0) < (Number(o.orderedQuantity) || 0)).length + " of " + done.length + " orders dispatched, last 90 days" };

    const rba = findings.filter((f) => f.source === "RBA report" && f.day >= d90);
    for (const [key, sev] of [["rbaMajor", "Major"], ["rbaMinor", "Minor"]] as const) {
      const n = rba.filter((f) => (f.severity || "Minor") === sev).reduce((s, f) => s + f.qty, 0);
      out[key] = { value: rba.length ? n : null, n, text: n + " " + sev.toLowerCase() + " findings in RBA reports, last 90 days" };
    }

    const closed = (jobs || []).filter((j) => j && j.closedAt && String(j.closedAt).slice(0, 10) >= d90 && Number(j.actualUnitsCut) > 0 && Number(j.issuedMetres) > 0);
    const metres = closed.reduce((s, j) => s + Number(j.issuedMetres), 0);
    const units = closed.reduce((s, j) => s + Number(j.actualUnitsCut), 0);
    out.material = { value: units > 0 ? Math.round((metres / units) * 100) / 100 : null, n: closed.length, text: Math.round(metres) + " m issued for " + units + " units cut, " + closed.length + " closed jobs, last 90 days" };

    // Inbound: deliveries that were inspected and passed, from the fabric stores receiving.
    // The stores write dates as day/month/year, so they are turned into year-month-day before being compared with the period start.
    const recent = (receivings || []).filter((r) => r && mmsDay(r.date) >= d90);
    const recv = recent.filter((r) => [r.qcColour, r.qcWidth, r.qcPackaging].some((v) => v === "PASS" || v === "FAIL"));
    const accepted = recv.filter((r) => ![r.qcColour, r.qcWidth, r.qcPackaging].includes("FAIL")).length;
    out.inbound = { value: rateOf(accepted, recv.length), n: recv.length, text: accepted + " of " + recv.length + " inspected deliveries passed, last 90 days" };
    const clean = recent.filter((r) => !(Number(r.discCount) > 0)).length;
    out.delivery = { value: rateOf(clean, recent.length), n: recent.length, text: clean + " of " + recent.length + " deliveries matched the delivery note, last 90 days" };
    const openDisc = (discrepancies || []).filter((x) => x && String(x.status || "").toUpperCase() === "OPEN").length;
    out.discrepancies = { value: discrepancies ? openDisc : null, n: openDisc, text: openDisc + " fabric discrepancies still open" };

    // The inspection forms: pieces that passed over pieces checked, and final inspection lots that passed.
    for (const key of ["inline", "eol", "embell"]) {
      const l = inspections.filter((x) => x.form === key && x.day >= d30);
      const checked = l.reduce((s, x) => s + (Number(x.checked) || 0), 0);
      const bad = l.reduce((s, x) => s + (Number(x.defective) || 0), 0);
      out[key] = { value: rateOf(Math.max(0, checked - bad), checked), n: checked, text: Math.max(0, checked - bad) + " of " + checked + " pieces passed, last 30 days" };
    }
    const fin = inspections.filter((x) => x.form === "final" && x.day >= d90);
    out.final = { value: rateOf(fin.filter((x) => x.result === "Pass").length, fin.length), n: fin.length, text: fin.filter((x) => x.result === "Pass").length + " of " + fin.length + " lots passed, last 90 days" };

    const open = actions.filter((a) => a.status === "open");
    const overdue = open.filter((a) => a.due && a.due < today).length;
    out.overdue = { value: overdue, n: open.length, text: overdue + " of " + open.length + " open actions past due" };
    return out;
  }, [decisions, orders, rejects, findings, actions, inspections, robot, jobs, receivings, discrepancies]);
  return { live, ready };
}

export const fieldCls = "mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
export const smallField = "h-8 w-full rounded-md border border-input bg-background px-2 text-sm";
