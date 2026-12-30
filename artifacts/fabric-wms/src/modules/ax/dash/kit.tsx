import { toneFor } from "../shared";
import type { TargetNow } from "../types";
import type { ReactNode } from "react";
import { Link } from "wouter";
import { PageHead } from "@/components/erp";
import { axApi, usePoll } from "../shared";
import { AsAtStamp } from "../reports/kit";

// Shared parts for every dashboard: a KPI tile, a list of plain-language insights, a titled panel, and a page frame that refreshes itself.
// A dashboard is a page that loads its numbers from the existing /api/ax endpoints and turns them into tiles, bars and sentences. HBars, Columns and Pareto come from ../reports/kit.
export type Tone = "good" | "warn" | "bad" | "info" | undefined;
const TEXT: Record<string, string> = { good: "text-green-700", warn: "text-amber-700", bad: "text-red-700", info: "text-gray-900" };
const DOT: Record<string, string> = { good: "#16a34a", warn: "#d97706", bad: "#dc2626", info: "#6b7280" };
const WORD: Record<string, string> = { good: "On track", warn: "Watch", bad: "Act", info: "Note" };

/** Fetch that never throws: a missing source gives null, so one broken report cannot blank the whole dashboard. */
export const get = <T,>(path: string): Promise<T | null> => axApi<T>(path).catch(() => null);

export function Kpi({ label, value, sub, tone, href, target }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: Tone; href?: string; target?: ReactNode }) {
  const body = (
    <div className="h-full rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-colors hover:border-gray-400">
      <div className="text-sm font-medium text-muted-foreground">{label}</div>
      <div className={"mt-1 whitespace-nowrap text-2xl font-semibold font-display tabular-nums xl:text-3xl " + (TEXT[tone || "info"] || "")}>{value}</div>
      {(sub || target) && <div className="mt-1 text-xs text-gray-600">{sub}{target ? <span className="ml-1 text-gray-500">Target {target}</span> : null}</div>}
    </div>
  );
  return href ? <Link href={href} className="block h-full rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary">{body}</Link> : body;
}
export const KpiGrid = ({ children, cols = 4 }: { children: ReactNode; cols?: 3 | 4 | 5 | 6 }) => (
  <div className={"mb-5 grid grid-cols-2 gap-3 " + (cols === 3 ? "md:grid-cols-3" : cols === 5 ? "md:grid-cols-3 xl:grid-cols-5" : cols === 6 ? "md:grid-cols-3 xl:grid-cols-6" : "md:grid-cols-4")}>{children}</div>
);

export type InsightItem = { tone: "good" | "warn" | "bad" | "info"; text: ReactNode; href?: string };
/** What the numbers mean, one sentence each, worst first. The word beside the dot means colour is never the only signal. */
export function Insights({ items, title = "What the numbers say", empty = "Nothing stands out right now." }: { items: InsightItem[]; title?: string; empty?: string }) {
  const rank = { bad: 0, warn: 1, info: 2, good: 3 } as const; const rows = [...items].sort((a, b) => rank[a.tone] - rank[b.tone]);
  return (
    <section aria-label={title} className="mb-5">
      <h2 className="mb-2 text-xs font-semibold text-muted-foreground">{title}</h2>
      {rows.length === 0 ? <p className="rounded-xl border border-gray-200 bg-white p-3 text-sm text-gray-600 shadow-sm">{empty}</p> : (
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white shadow-sm">
          {rows.map((r, i) => (
            <li key={i} className="flex flex-wrap items-center gap-3 p-2.5 text-sm">
              <span className="inline-flex w-20 shrink-0 items-center gap-1.5 text-xs font-medium" style={{ color: DOT[r.tone] }}><span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: DOT[r.tone] }} />{WORD[r.tone]}</span>
              <span className="min-w-0 flex-1 text-gray-900">{r.text}</span>
              {r.href && <Link href={r.href} className="shrink-0 text-xs font-medium text-primary underline">Open</Link>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export const Panel = ({ title, sub, children, className = "" }: { title: string; sub?: string; children: ReactNode; className?: string }) => (
  <div className={"rounded-xl border border-gray-200 bg-white p-4 shadow-sm " + className}>
    <h2 className="text-sm font-semibold text-gray-900">{title}</h2>{sub && <p className="mb-2 text-xs text-gray-500">{sub}</p>}<div className={sub ? "" : "mt-2"}>{children}</div>
  </div>
);

/** The page frame: title, as-at stamp, refresh every minute, and a plain message when nothing loaded. */
export function DashPage<T>({ title, sub, load, children, ms = 60_000, right }: { title: string; sub?: string; load: () => Promise<T>; children: (d: T) => ReactNode; ms?: number; right?: ReactNode }) {
  const { data, err, reload } = usePoll(load, ms, []); const at = data ? new Date().toISOString() : "";
  return (
    <>
      <PageHead title={title} sub={sub}>{right}</PageHead>
      {data ? <>{children(data)}<p className="mt-3"><AsAtStamp at={at} onRefresh={reload} /></p></> : err ? <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">This dashboard could not load: {err}</p> : <p className="text-sm text-gray-500" role="status">Loading...</p>}
    </>
  );
}

// small helpers so every dashboard words its numbers the same way
export const pct = (n: number | null | undefined, d = 0) => (n === null || n === undefined || !isFinite(n) ? "-" : n.toFixed(d) + "%");
export const plural = (n: number, one: string, many = one + "s") => n + " " + (n === 1 ? one : many);
export const toneVs = (v: number | null | undefined, t: TargetNow | null): "good" | "warn" | "bad" | "info" => toneFor(v, t) ?? "info";
