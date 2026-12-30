import { say } from "@/lib/words";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { axApi, send } from "@/lib/erpApi";
import { useLoad } from "@/components/erp";
import { judge, STATUS_COLOUR, STATUS_WORD } from "@workspace/production-calc/antex";
import type { Lookups as Lk, TargetNow } from "./types";
import type { Lookups, Risk } from "./types";

export { axApi, send };

// ---------------------------------------------------------------- formatting (South African time, metres with thin separators)
const TZ = "Africa/Johannesburg";
export const fmtM = (n: number | null | undefined, digits = 0) => (n === null || n === undefined ? "" : n.toLocaleString("en-ZA", { minimumFractionDigits: digits, maximumFractionDigits: digits }) + " m");
/** Metres, or pieces for something sold by the piece (metres of cord are kept underneath). */
export const fmtQty = (m: number | null | undefined, lenCm?: number | null) => (lenCm && m !== null && m !== undefined ? fmtNum(Math.round((m * 100) / lenCm)) + " pieces" : fmtM(m));
/** The length of one piece when the product is sold by the piece, else 0. */
export const pieceLen = (p: { unit?: string; pieceLenCm?: number | null } | null | undefined) => (p && p.unit === "each" ? p.pieceLenCm || 0 : 0);
export const fmtNum = (n: number | null | undefined, digits = 0) => (n === null || n === undefined ? "" : n.toLocaleString("en-ZA", { minimumFractionDigits: digits, maximumFractionDigits: digits }));
export const fmtKg = (n: number | null | undefined, digits = 1) => (n === null || n === undefined ? "" : fmtNum(n, digits) + " kg");
export const fmtRand = (n: number | null | undefined) => (n === null || n === undefined ? "" : "R " + Math.round(n).toLocaleString("en-ZA"));
export const fmtDateTime = (s?: string | null) => (s ? new Date(s).toLocaleString("en-ZA", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }) : "");
export const fmtDay = (s?: string | null) => (s ? new Date(s).toLocaleDateString("en-ZA", { timeZone: TZ, weekday: "short", day: "2-digit", month: "short" }) : "");
export const fmtHM = (s?: string | null) => (s ? new Date(s).toLocaleTimeString("en-ZA", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }) : "");
export const dueDay = (s?: string | null) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) return ""; return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString("en-ZA", { timeZone: "UTC", day: "2-digit", month: "short" }); };
/** A date that came from the API as a DATE column is an ISO timestamp at 22:00 UTC the day before; take the SA calendar day. */
export const saDayOf = (s?: string | null) => (s ? new Date(s).toLocaleDateString("en-CA", { timeZone: TZ }) : "");
export const minutesText = (m: number) => (m < 60 ? Math.round(m) + " min" : Math.floor(m / 60) + " h " + String(Math.round(m % 60)).padStart(2, "0") + " min");
export const ago = (s?: string | null) => { if (!s) return ""; const m = Math.max(0, Math.round((Date.now() - new Date(s).getTime()) / 60000)); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.floor(m / 60) + " h ago" : Math.floor(m / 1440) + " d ago"; };
export const todaySA = () => new Date().toLocaleDateString("en-CA", { timeZone: TZ });

// ---------------------------------------------------------------- risk colours (one meaning everywhere: green on track, amber at risk, red late, grey no date)
// The shared status colours (lib/production-calc) are 2.3 to 4.4 : 1 on white for amber, green and grey, too light for the words they colour; these are darker versions of the same hues (5.3, 5.1 and 5.3 : 1). Late red is unchanged.
export const RISK_COLOUR: Record<Risk, string> = { ...(STATUS_COLOUR as Record<Risk, string>), on_track: "#267a50", at_risk: "#956400", no_date: "#6b6b6b" };
// no_date also means "not planned yet" (no predicted finish), so "No due date" was wrong for an order that has a due date
export const RISK_WORD: Record<Risk, string> = { ...(STATUS_WORD as Record<Risk, string>), no_date: "No plan yet" };
export function RiskPill({ risk }: { risk: Risk }) {
  return <span className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium" style={{ borderColor: RISK_COLOUR[risk], color: RISK_COLOUR[risk] }}><span className="inline-block h-2 w-2 rounded-full" style={{ background: RISK_COLOUR[risk] }} />{RISK_WORD[risk]}</span>;
}

// ---------------------------------------------------------------- data hooks
/** Departments, machines, routes, packaging, reasons and settings in one request. */
export function useLookups() {
  const { data, err, reload } = useLoad<Lookups>(() => axApi("/lookups"), []);
  const dept = (key: string) => data?.departments.find((d) => d.key === key);
  return { lookups: data, err, reload, deptName: (key: string) => dept(key)?.name || key, deptColour: (key: string) => dept(key)?.colour || "#006600", dept };
}

/** Like useLoad but asks again every `ms` milliseconds while the page is open and the tab is showing (for boards and screens). */
export function usePoll<T>(fn: () => Promise<T>, ms: number, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null); const [err, setErr] = useState(""); const [n, setN] = useState(0); const fnRef = useRef(fn); fnRef.current = fn;
  useEffect(() => {
    let live = true; let timer: number | undefined;
    const run = async () => { try { const d = await fnRef.current(); if (live) { setData(d); setErr(""); } } catch (e: any) { if (live) setErr(e.message || String(e)); } if (live) timer = window.setTimeout(() => { if (!document.hidden) void run(); else timer = window.setTimeout(run, ms); }, ms); };
    void run();
    return () => { live = false; if (timer) window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n, ms]);
  return { data, err, reload: () => setN((x) => x + 1), setData };
}

// ---------------------------------------------------------------- department buttons (the filter next to Add plan)
export function DeptButtons({ value, onChange, allLabel = "All departments", departments }: { value: string; onChange: (key: string) => void; allLabel?: string; departments: { key: string; name: string; colour: string }[] }) {
  const base = "min-h-[40px] pointer-coarse:min-h-12 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors";
  return (
    <div className="inline-flex flex-wrap gap-1" role="group" aria-label="Department">
      {allLabel && <button type="button" className={base + (value === "" ? " border-primary bg-primary text-white" : " border-gray-300 bg-white text-gray-700 hover:bg-gray-50")} aria-pressed={value === ""} onClick={() => onChange("")}>{allLabel}</button>}
      {departments.map((d) => <button key={d.key} type="button" aria-pressed={value === d.key} className={base + (value === d.key ? " text-white" : " border-gray-300 bg-white text-gray-700 hover:bg-gray-50")} style={value === d.key ? { background: d.colour, borderColor: d.colour } : undefined} onClick={() => onChange(d.key)}>{d.name}</button>)}
    </div>
  );
}

/** A small number tile for the top of a page. */
export function Stat({ label, value, sub, tone }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: "good" | "warn" | "bad" }) {
  const c = tone === "bad" ? "text-red-700" : tone === "warn" ? "text-amber-700" : tone === "good" ? "text-green-700" : "text-gray-900";
  return <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm"><div className="text-sm font-medium text-muted-foreground">{say(label)}</div><div className={"mt-1 text-2xl font-semibold font-display " + c}>{value}</div>{sub ? <div className="text-xs text-gray-500">{say(sub)}</div> : null}</div>;
}

/** Reads and sets one query-string value (the chosen department, a tab) so a link or a refresh keeps it. */
export function useQueryParam(name: string, fallback = ""): [string, (v: string) => void] {
  const get = () => new URLSearchParams(window.location.search).get(name) || fallback;
  const [v, setV] = useState(get);
  useEffect(() => { const on = () => setV(get()); window.addEventListener("popstate", on); return () => window.removeEventListener("popstate", on); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [v, (x: string) => { const u = new URL(window.location.href); if (x) u.searchParams.set(name, x); else u.searchParams.delete(name); window.history.replaceState(null, "", u.pathname + u.search + u.hash); setV(x); }];
}

// Targets come from Settings, Targets. No screen carries a number of its own.
export const targetOf = (lk: Lk | null | undefined, kind: string, dept = ""): TargetNow | null => lk?.targets?.[dept]?.[kind] ?? lk?.targets?.[""]?.[kind] ?? null;
/** good, warn or bad against a target, or undefined when there is no target or no figure. */
export const toneFor = (x: number | null | undefined, t: TargetNow | null | undefined, higher = true) => judge(x, t, higher) ?? undefined;

