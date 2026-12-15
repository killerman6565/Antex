import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { loadKey, peek, fetchOnce } from "@/lib/loadCache";
import { explain } from "@/lib/glossary";

// Small building blocks the ERP modules share, so the new pages look like the existing ones (same cards, tables, buttons, tabs).

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-display font-semibold text-foreground md:text-3xl">{title}</h1>
        {sub && <p className="mt-1 text-muted-foreground">{sub}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Btn({ kind = "primary", className = "", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "primary" | "plain" | "danger" }) {
  const look = kind === "primary" ? "bg-primary text-primary-foreground hover:opacity-90" : kind === "danger" ? "border border-red-300 bg-white text-red-700 hover:bg-red-50" : "border border-gray-300 bg-white text-gray-800 hover:bg-gray-50";
  return <button {...p} className={"rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50 " + look + " " + className} />;
}

export function Card({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <div className={"rounded-xl border border-gray-200 bg-white shadow-sm " + className}>
      {title && <div className="border-b border-gray-100 px-3 py-2 text-sm font-semibold">{title}</div>}
      <div className="p-3">{children}</div>
    </div>
  );
}

// A message that means the server was busy or unreachable, not that the person did something wrong: shown as "did not load" with a button, never as a half empty page.
const TRANSIENT = /failed to fetch|networkerror|load failed|still starting|bad gateway|service unavailable|gateway time-?out|timed out|timeout|too many|temporarily/i;
export function Notice({ kind = "error", children }: { kind?: "error" | "ok"; children: ReactNode }) {
  if (!children) return null;
  if (kind === "error" && typeof children === "string" && TRANSIENT.test(children)) {
    return (
      <div className="mb-3 flex flex-wrap items-center gap-3 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900" data-testid="did-not-load">
        <span>This part did not load, so what you see may be incomplete. The server was busy or could not be reached.</span>
        <button type="button" className="rounded border border-amber-400 bg-white px-3 py-1 font-medium hover:bg-amber-100" onClick={() => window.location.reload()}>Try again</button>
      </div>
    );
  }
  return <div className={"mb-3 rounded border p-2 text-sm " + (kind === "error" ? "border-red-300 bg-red-50 text-red-800" : "border-green-300 bg-green-50 text-green-800")}>{children}</div>;
}

export function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={"block text-sm " + className}>
      <span className="mb-0.5 block text-xs font-medium text-gray-500" title={explain(label) || undefined}>{label}{explain(label) && <span className="ml-1 normal-case text-gray-400" aria-hidden="true">(?)</span>}</span>
      {children}
    </label>
  );
}

export const inputCls = "w-full rounded border border-gray-300 bg-white px-2 py-1.5 text-sm focus:border-primary focus:outline-none";

// On a phone (under 640 px) every row becomes a card, with the column heading beside each value (index.css, table.cards). The labels are copied from the headings after each render, so every page that uses Table gets this.
export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: string }) {
  const rows = Array.isArray(children) ? children.length : children ? 1 : 0;
  const ref = useRef<HTMLTableElement>(null);
  useLayoutEffect(() => {
    const t = ref.current; if (!t) return;
    const names = Array.from(t.querySelectorAll("thead th")).map((h) => (h.textContent || "").replace(/\(\?\)$/, "").trim());
    t.querySelectorAll("tbody tr").forEach((tr) => Array.from(tr.children).forEach((td, i) => { if ((td as HTMLElement).getAttribute("colspan")) return; const n = names[i] || ""; if (n && td.getAttribute("data-label") !== n) td.setAttribute("data-label", n); }));
  });
  return (
    <div className="overflow-x-auto rounded border border-gray-200 bg-white">
      <table ref={ref} className="cards w-full text-sm">
        <thead className="bg-gray-50 text-left text-xs  text-gray-500">
          <tr>{head.map((h, i) => <th key={i} className="p-2" title={explain(h) || undefined}>{h}{explain(h) && <span className="ml-1 normal-case text-gray-400" aria-hidden="true">(?)</span>}</th>)}</tr>
        </thead>
        <tbody>
          {children}
          {rows === 0 && empty && <tr><td className="p-3 text-gray-500" colSpan={head.length}>{empty}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

const BADGE: Record<string, string> = {
  development: "bg-gray-100 text-gray-700", sampling: "bg-amber-100 text-amber-800", fit_approved: "bg-blue-100 text-blue-800", sealed: "bg-blue-100 text-blue-800",
  adopted: "bg-green-100 text-green-800", dropped: "bg-red-100 text-red-700",
  enquiry: "bg-gray-100 text-gray-700", quoted: "bg-amber-100 text-amber-800", accepted: "bg-green-100 text-green-800", lost: "bg-red-100 text-red-700",
  pending: "bg-amber-100 text-amber-800", approved: "bg-green-100 text-green-800", rejected: "bg-red-100 text-red-700", draft: "bg-gray-100 text-gray-700",
  not_approved: "bg-gray-100 text-gray-700", issued: "bg-blue-100 text-blue-800", part_received: "bg-amber-100 text-amber-800", received: "bg-green-100 text-green-800", closed: "bg-blue-100 text-blue-800", cancelled: "bg-red-100 text-red-700",
  open: "bg-gray-100 text-gray-700", part_allocated: "bg-amber-100 text-amber-800", allocated: "bg-blue-100 text-blue-800", part_shipped: "bg-amber-100 text-amber-800", shipped: "bg-green-100 text-green-800", invoiced: "bg-blue-100 text-blue-800", planned: "bg-gray-100 text-gray-700", unpicked: "bg-gray-100 text-gray-700", picked: "bg-blue-100 text-blue-800", packed: "bg-blue-100 text-blue-800",
  matched: "bg-blue-100 text-blue-800", disputed: "bg-red-100 text-red-700", paid: "bg-green-100 text-green-800", part_paid: "bg-amber-100 text-amber-800", void: "bg-gray-200 text-gray-600", returned: "bg-blue-100 text-blue-800",
  on_track: "bg-green-100 text-green-800", at_risk: "bg-amber-100 text-amber-800", late: "bg-red-100 text-red-700", delivered: "bg-blue-100 text-blue-800", no_date: "bg-gray-100 text-gray-700",
};
export const STATUS_LABEL: Record<string, string> = {
  development: "In development", sampling: "Sampling", fit_approved: "Fit approved", sealed: "Sealed", adopted: "Adopted", dropped: "Dropped",
  enquiry: "Enquiry", quoted: "Quoted", accepted: "Accepted", lost: "Lost", pending: "Pending", approved: "Approved", rejected: "Rejected", draft: "Draft",
  not_approved: "Not approved", issued: "Issued", part_received: "Part received", received: "Received", closed: "Closed", cancelled: "Cancelled",
  open: "Open", part_allocated: "Part allocated", allocated: "Allocated", part_shipped: "Part shipped", shipped: "Shipped", invoiced: "Invoiced", planned: "Planned", unpicked: "Not picked", picked: "Picked", packed: "Packed",
  matched: "Matched", disputed: "Disputed", paid: "Paid", part_paid: "Part paid", void: "Void", returned: "Returned",
  on_track: "On track", at_risk: "At risk", late: "Late", delivered: "Delivered", no_date: "No date",
};
export function Badge({ value }: { value: string }) {
  return <span className={"inline-block rounded-full px-2 py-0.5 text-xs font-medium " + (BADGE[value] || "bg-gray-100 text-gray-700")}>{STATUS_LABEL[value] || value}</span>;
}

// Loads something once and again when load() is called. Keeps the error text for a Notice.
// What it asked for is kept for a short time (lib/loadCache.ts): coming back to a page shows the last answer at once and refreshes it behind, and a save anywhere makes every kept answer stale.
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const key = loadKey(fn, deps);
  const first = peek<T>(key);
  const [data, setData] = useState<T | null>(first ? first.data : null);
  const [err, setErr] = useState("");
  const [n, setN] = useState(0);
  const forced = useRef(false);
  useEffect(() => {
    let live = true;
    const hit = forced.current ? null : peek<T>(key);
    forced.current = false;
    if (hit) { setData(hit.data); setErr(""); if (hit.fresh) return () => { live = false; }; }
    fetchOnce(key, fn).then((d) => { if (live) { setData(d); setErr(""); } }).catch((e) => { if (live) setErr(e.message || String(e)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { data, err, reload: () => { forced.current = true; setN((x) => x + 1); }, setData };
}

export const fmtMoney = (n: number | null | undefined) => (n === null || n === undefined ? "" : "R " + n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
export const fmtDate = (s?: string | null) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };

// "Worked out at 10:42" for a stored answer (the health check, a dashboard, Today), with a Refresh that works them all out again (administrators).
export function AsAt({ at, onDone }: { at?: string; onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const t = at ? new Date(at) : null;
  if (!t || isNaN(t.getTime())) return null;
  const hh = String(t.getHours()).padStart(2, "0") + ":" + String(t.getMinutes()).padStart(2, "0");
  return (
    <span className="text-xs text-gray-500" data-testid="as-at">
      Worked out at {hh}.{" "}
      <button type="button" className="underline disabled:opacity-50" disabled={busy} onClick={async () => { setBusy(true); setErr(""); try { await fetch("/api/mgmt/facts/refresh", { method: "POST" }).then((r) => { if (!r.ok) throw new Error(r.status === 403 ? "Only an administrator can refresh." : "Could not refresh."); }); onDone && onDone(); } catch (e: any) { setErr(e.message); } setBusy(false); }}>{busy ? "Refreshing..." : "Refresh"}</button>
      {err && <span className="ml-1 text-red-700">{err}</span>}
    </span>
  );
}
