import { say } from "@/lib/words";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { addDays, saToday } from "@workspace/production-calc/antex";
import { Btn, inputCls } from "@/components/erp";
import { axApi } from "../shared";

// Small pieces shared by Today, Raw materials, Reports and Masters: a dialog, tabs, a CSV download, a date range and flat bar charts.
// Charts are plain CSS or SVG: no gridlines, no value axes, the number written on the bar, one baseline. Only the brand green and greys.
export const GREEN = "#006600";
export const GREY = "#8a8a8a";

// ---------------------------------------------------------------- dialog (traps focus, closes on Escape)
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>("input,select,textarea,button:not([data-close])");
    (first || box.current)?.focus();
    return () => prev?.focus?.();
  }, []);
  // on the document, so Escape and Tab still work after a button that held focus has been replaced (a step changes to the next)
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => { const on = (e: KeyboardEvent) => onKey(e); document.addEventListener("keydown", on); return () => document.removeEventListener("keydown", on); });
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as Element | null)?.closest?.('[role="alertdialog"]')) return; // a question asked from inside this dialog keeps its own Escape and Tab
    if (e.key === "Escape") { e.stopPropagation(); closeRef.current(); return; }
    if (e.key !== "Tab" || !box.current) return;
    const f = Array.from(box.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex='-1'])"));
    if (!f.length) return;
    const a = f[0], z = f[f.length - 1];
    if (!box.current.contains(document.activeElement)) { e.preventDefault(); a.focus(); } else if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:p-8" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={"w-full rounded-lg bg-white shadow-xl outline-none " + (wide ? "max-w-3xl" : "max-w-lg")}>
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3"><h2 className="text-base font-semibold">{title}</h2><button type="button" data-close onClick={onClose} className="min-h-[44px] pointer-coarse:min-h-12 rounded px-3 py-1 text-sm text-gray-600 hover:bg-gray-100" aria-label="Close">Close</button></div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

// ---------------------------------------------------------------- tabs (links when a route is given, buttons otherwise)
export function TabBar({ tabs, active, onSelect, label }: { tabs: { key: string; label: string; href?: string }[]; active: string; onSelect?: (k: string) => void; label: string }) {
  return (
    <nav className="mb-4 flex flex-wrap gap-1 border-b border-gray-200" aria-label={label}>
      {tabs.map((t) => {
        const on = t.key === active; const cls = "-mb-px inline-flex min-h-[44px] pointer-coarse:min-h-12 items-center rounded-t border border-b-0 px-3 py-1.5 text-sm font-medium " + (on ? "border-gray-200 bg-white text-primary" : "border-transparent text-gray-600 hover:bg-gray-100");
        return t.href ? <Link key={t.key} href={t.href} className={cls} aria-current={on ? "page" : undefined}>{say(t.label)}</Link>
          : <button key={t.key} type="button" className={cls} aria-current={on ? "page" : undefined} onClick={() => onSelect?.(t.key)}>{say(t.label)}</button>;
      })}
    </nav>
  );
}

// ---------------------------------------------------------------- CSV (opens in Excel: UTF-8 with a byte order mark)
const cell = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v); return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export type CsvSpec = { name: string; head: string[]; rows: (string | number | null | undefined)[][] };
export function csvText(c: CsvSpec) { return "﻿" + [c.head, ...c.rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n"; }
export function downloadText(filename: string, text: string, mime = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a"); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export const downloadCsv = (c: CsvSpec) => downloadText(c.name + "-" + saToday() + ".csv", csvText(c));
/** A minimal CSV reader for the product import: quoted cells, commas or semicolons, CRLF. */
export function parseCsv(src: string): string[][] {
  const text = src.replace(/^﻿/, ""); const first = text.split(/\r?\n/)[0] || ""; const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ";" : ",";
  const rows: string[][] = []; let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === sep) { row.push(cur); cur = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); cur = ""; if (row.some((x) => x.trim())) rows.push(row); row = []; } else cur += c;
  }
  row.push(cur); if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

export function CsvButton({ spec }: { spec: CsvSpec | null }) {
  return <Btn kind="plain" type="button" disabled={!spec || !spec.rows.length} onClick={() => spec && downloadCsv(spec)}>Download CSV</Btn>;
}

// ---------------------------------------------------------------- a report's data: fetched on a change of path, with an "as at" time and a refresh
export function useReport<T>(path: string) {
  const [state, setState] = useState<{ data: T | null; err: string; at: string; loading: boolean }>({ data: null, err: "", at: "", loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true; setState((s) => ({ ...s, loading: true, err: "" }));
    axApi<T>(path).then((d) => { if (live) setState({ data: d, err: "", at: new Date().toISOString(), loading: false }); }).catch((e) => { if (live) setState((s) => ({ ...s, err: e.message || String(e), loading: false })); });
    return () => { live = false; };
  }, [path, n]);
  return { ...state, reload: () => setN((x) => x + 1) };
}

// ---------------------------------------------------------------- date range
export type Preset = "today" | "7d" | "30d" | "month" | "custom";
export type Range = { preset: Preset; from: string; to: string };
export const PRESETS: { key: Preset; label: string }[] = [{ key: "today", label: "Today" }, { key: "7d", label: "7 days" }, { key: "30d", label: "30 days" }, { key: "month", label: "This month" }, { key: "custom", label: "Custom" }];
export function rangeFor(preset: Preset, keep?: Range): Range {
  const t = saToday();
  if (preset === "today") return { preset, from: t, to: t };
  if (preset === "7d") return { preset, from: addDays(t, -6), to: t };
  if (preset === "30d") return { preset, from: addDays(t, -29), to: t };
  if (preset === "month") return { preset, from: t.slice(0, 8) + "01", to: t };
  return { preset, from: keep?.from || addDays(t, -6), to: keep?.to || t };
}
export function RangePicker({ range, onChange }: { range: Range; onChange: (r: Range) => void }) {
  const b = "rounded-md border px-3 py-1.5 text-sm font-medium ";
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="inline-flex flex-wrap gap-1" role="group" aria-label="Date range">
        {PRESETS.map((p) => <button key={p.key} type="button" aria-pressed={range.preset === p.key} className={b + (range.preset === p.key ? "border-primary bg-primary text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50")} onClick={() => onChange(rangeFor(p.key, range))}>{p.label}</button>)}
      </div>
      {range.preset === "custom" && (
        <>
          <label className="text-xs text-gray-500">From<input type="date" className={inputCls + " mt-0.5 block w-40"} value={range.from} max={range.to} onChange={(e) => e.target.value && onChange({ ...range, from: e.target.value })} /></label>
          <label className="text-xs text-gray-500">To<input type="date" className={inputCls + " mt-0.5 block w-40"} value={range.to} min={range.from} max={saToday()} onChange={(e) => e.target.value && onChange({ ...range, to: e.target.value })} /></label>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- charts
export type BarRow = { label: string; value: number; text: string; colour?: string; sub?: string };
/** Horizontal bars with the value written at the end. `marker` draws a thin line at a value (a target). */
export function HBars({ rows, max, marker, markerLabel, labelW = 150 }: { rows: BarRow[]; max?: number; marker?: number; markerLabel?: string; labelW?: number }) {
  const m = max ?? Math.max(1e-9, ...rows.map((r) => r.value));
  if (!rows.length) return null;
  return (
    <div>
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center gap-2 text-sm">
            <div className="shrink-0 truncate text-right text-gray-700" style={{ width: labelW }} title={r.label}>{r.label}</div>
            <div className="relative h-5 flex-1 border-l border-gray-500">
              <div className="h-full" style={{ width: Math.max(0, Math.min(100, (r.value / m) * 100)) + "%", background: r.colour || GREEN }} />
              {marker !== undefined && <div className="absolute -bottom-0.5 -top-0.5 w-0.5 bg-gray-800" style={{ left: Math.min(100, (marker / m) * 100) + "%" }} />}
            </div>
            <div className="w-28 shrink-0 tabular-nums text-gray-900">{r.text}{r.sub ? <span className="ml-1 text-xs text-gray-500">{r.sub}</span> : null}</div>
          </li>
        ))}
      </ul>
      {marker !== undefined && markerLabel && <p className="mt-2 text-xs text-gray-500"><span className="mr-1 inline-block h-3 w-0.5 translate-y-0.5 bg-gray-800" />{say(markerLabel)}</p>}
    </div>
  );
}

/** Columns for a short run of days. Value on top, label below, one baseline. */
export function Columns({ rows, height = 140 }: { rows: { label: string; value: number; text: string }[]; height?: number }) {
  const m = Math.max(1e-9, ...rows.map((r) => r.value));
  if (!rows.length) return null;
  return (
    <div className="overflow-x-auto">
      <div className="flex items-end gap-1 border-b border-gray-500 px-1" style={{ height: height + 20, minWidth: rows.length * 34 }}>
        {rows.map((r) => (
          <div key={r.label} className="flex flex-1 flex-col items-center justify-end" style={{ height: "100%" }}>
            <span className="mb-0.5 text-xs tabular-nums text-gray-800">{r.text}</span>
            <div className="w-full max-w-[44px]" style={{ height: Math.max(1, (r.value / m) * height) + "px", background: GREEN }} />
          </div>
        ))}
      </div>
      <div className="flex gap-1 px-1 pt-1" style={{ minWidth: rows.length * 34 }}>{rows.map((r) => <div key={r.label} className="flex-1 text-center text-xs text-gray-500">{r.label}</div>)}</div>
    </div>
  );
}

const wrap = (s: string, n = 13) => { const out: string[] = []; let cur = ""; for (const w of s.split(" ")) { if ((cur + " " + w).trim().length > n && cur) { out.push(cur); cur = w; } else cur = (cur + " " + w).trim(); } if (cur) out.push(cur); return out.slice(0, 3); };
/** Pareto: bars in minutes, the cumulative share as a line with the percentage written on it. */
export function Pareto({ rows }: { rows: { reason: string; minutes: number; cumPct: number }[] }) {
  if (!rows.length) return null;
  const W = Math.max(360, rows.length * 110), H = 280, top = 24, base = 200, bw = (W - 20) / rows.length; const max = Math.max(1, ...rows.map((r) => r.minutes));
  const pts = rows.map((r, i) => [10 + bw * i + bw / 2, top + (1 - r.cumPct / 100) * (base - top)] as const);
  return (
    <div className="overflow-x-auto">
      <svg viewBox={"0 0 " + W + " " + H} width={W} height={H} role="img" aria-label="Lost minutes by reason, biggest first, with the running share">
        <line x1="10" x2={W - 10} y1={base} y2={base} stroke="#6b7280" />
        {rows.map((r, i) => { const h = (r.minutes / max) * (base - top - 20); return (
          <g key={r.reason}>
            <rect x={10 + bw * i + bw / 2 - Math.min(70, bw * 0.64) / 2} y={base - h} width={Math.min(70, bw * 0.64)} height={h} fill={GREEN} />
            <text x={10 + bw * i + bw / 2} y={base - h - 4} textAnchor="middle" fontSize="11" fill="#111">{Math.round(r.minutes)}</text>
            <text textAnchor="middle" fontSize="11" fill="#555">{wrap(r.reason).map((l, k) => <tspan key={k} x={10 + bw * i + bw / 2} y={base + 16 + k * 13}>{l}</tspan>)}</text>
          </g>); })}
        <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={GREY} strokeWidth="2" />
        {pts.map((p, i) => <g key={i}><circle cx={p[0]} cy={p[1]} r="3" fill={GREY} /><text x={p[0]} y={p[1] - 7} textAnchor="middle" fontSize="11" fill="#555">{rows[i].cumPct}%</text></g>)}
      </svg>
      <p className="text-xs text-gray-500">Bars are minutes lost. The grey line is the running share of all lost minutes.</p>
    </div>
  );
}

/** "Worked out at 10:42" with a refresh. */
export function AsAtStamp({ at, onRefresh, busy }: { at: string; onRefresh: () => void; busy?: boolean }) {
  if (!at) return null;
  const t = new Date(at).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  return <span className="text-xs text-gray-500">As at {t}. <button type="button" className="underline disabled:opacity-50" disabled={busy} onClick={onRefresh}>{busy ? "Refreshing..." : "Refresh"}</button></span>;
}
