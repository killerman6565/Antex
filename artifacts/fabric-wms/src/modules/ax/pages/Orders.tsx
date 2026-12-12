import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { PageHead, Btn, Notice, Table, useLoad, fmtDate } from "@/components/erp";
import { axApi, useLookups, useQueryParam, DeptButtons, RiskPill, Stat, fmtM } from "../shared";
import type { Risk } from "../types";
import { isoDue } from "../orders/dates";

type Row = { id: number; no: string; customer: string; po: string; due: string | null; stockOrder: boolean; lines: number; depts: string[]; stage: string; risk: Risk; orderedM: number; producedM: number; packedM: number; progressPct: number; overM: number };
type Part = { orderedM: number; producedM: number };

const STAGE_WORD: Record<string, string> = { waiting: "Waiting", planned: "Planned", running: "Running", made: "Made", packed: "Packed", dispatched: "Dispatched", cancelled: "Cancelled" };
const isOpen = (r: Row) => r.stage !== "dispatched" && r.stage !== "cancelled";
const isDone = (r: Row) => r.stage === "packed" || r.stage === "dispatched";

export default function Orders(_p: any) {
  const [, go] = useLocation();
  const { lookups, deptName, deptColour } = useLookups();
  const [dept, setDept] = useQueryParam("dept");
  const [status, setStatus] = useQueryParam("status", "open");
  const [q, setQ] = useQueryParam("q");
  const [typed, setTyped] = useState(q);
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 300); return () => clearTimeout(t); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed]);

  const qs = (extra: string) => "?limit=400" + (q ? "&q=" + encodeURIComponent(q) : "") + extra;
  const list = useLoad<Row[]>(() => axApi("/orders" + qs(dept ? "&dept=" + encodeURIComponent(dept) : "")), [q, dept]);
  // The list gives one total per order. For the per-department strip we ask once for each department (the server then counts only that department's lines).
  const depts = lookups?.departments || [];
  const deptKeys = depts.map((d) => d.key).join(",");
  const parts = useLoad<Record<string, Record<number, Part>>>(async () => {
    const all = await Promise.all(deptKeys.split(",").filter(Boolean).map((k) => axApi<Row[]>("/orders" + qs("&dept=" + encodeURIComponent(k))).then((rows) => [k, rows] as const)));
    const out: Record<string, Record<number, Part>> = {};
    for (const [k, rows] of all) for (const r of rows) (out[k] ||= {})[r.id] = { orderedM: r.orderedM, producedM: r.producedM };
    return out;
  }, [q, deptKeys]);

  const rows = list.data || [];
  const tiles = useMemo(() => ({ open: rows.filter(isOpen).length, late: rows.filter((r) => isOpen(r) && r.risk === "late").length, risk: rows.filter((r) => isOpen(r) && r.risk === "at_risk").length, unplanned: rows.filter((r) => r.stage === "waiting").length }), [rows]);
  const shown = rows.filter((r) => status === "all" ? r.stage !== "cancelled" : status === "done" ? isDone(r) : status === "late" ? isOpen(r) && r.risk === "late" : isOpen(r));

  const tab = (key: string, label: string) => <button key={key} type="button" aria-pressed={status === key} onClick={() => setStatus(key)} className={"rounded-md border px-3 py-1.5 text-sm font-medium " + (status === key ? "border-primary bg-primary text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50")}>{label}</button>;

  return (
    <div className="p-4">
      <PageHead title="Orders" sub="Every customer order, how far it has got and whether it will be on time.">
        <Btn onClick={() => go("/orders/new")}>New order</Btn>
      </PageHead>
      <Notice>{list.err}</Notice>
      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat label="Open orders" value={tiles.open} />
        <Stat label="Late" value={tiles.late} tone={tiles.late ? "bad" : "good"} />
        <Stat label="At risk" value={tiles.risk} tone={tiles.risk ? "warn" : "good"} />
        <Stat label="Not planned yet" value={tiles.unplanned} sub="No machine booked" tone={tiles.unplanned ? "warn" : undefined} />
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <DeptButtons value={dept} onChange={setDept} departments={depts} />
        <div className="inline-flex gap-1" role="group" aria-label="Status">{tab("open", "Open")}{tab("late", "Late")}{tab("done", "Done")}{tab("all", "All")}</div>
        <label className="ml-auto text-sm"><span className="sr-only">Search orders</span>
          <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Customer, order no, product or PO" className="w-72 rounded border border-gray-300 px-2 py-1.5 text-sm focus:border-primary focus:outline-none" />
        </label>
      </div>
      {!list.data && !list.err ? <p className="text-sm text-gray-500">Loading orders...</p> : (
        <Table head={["Order", "Customer", "Due", "Ordered", "Made", "Packed", "Stage", "Risk", "Departments"]} empty="No orders match. Change the filters or add a new order.">
          {shown.map((r) => (
            <tr key={r.id} className="cursor-pointer border-t border-gray-100 hover:bg-gray-50" onClick={() => go("/orders/" + r.id)}>
              <td className="p-2 font-medium"><a href={"/orders/" + r.id} className="text-primary underline" onClick={(e) => { e.preventDefault(); e.stopPropagation(); go("/orders/" + r.id); }}>{r.no}</a>{r.po ? <div className="text-xs font-normal text-gray-500">PO {r.po}</div> : null}</td>
              <td className="p-2">{r.stockOrder ? "Stock order" : r.customer}<div className="text-xs text-gray-500">{r.lines} line{r.lines === 1 ? "" : "s"}</div></td>
              <td className="p-2 whitespace-nowrap">{isoDue(r.due) ? fmtDate(isoDue(r.due)) : "No date"}</td>
              <td className="p-2 whitespace-nowrap">{fmtM(r.orderedM)}</td>
              <td className="p-2 whitespace-nowrap">{fmtM(r.producedM)}{r.overM > 0 ? <div className="text-xs text-amber-700">+{fmtM(r.overM)} over</div> : null}</td>
              <td className="p-2 whitespace-nowrap">{fmtM(r.packedM)}<div className="text-xs text-gray-500">{r.progressPct}%</div></td>
              <td className="p-2">{STAGE_WORD[r.stage] || r.stage}</td>
              <td className="p-2"><RiskPill risk={r.risk} /></td>
              <td className="p-2 min-w-[11rem]">
                {r.depts.map((k) => {
                  const p = parts.data?.[k]?.[r.id]; const pct = p && p.orderedM > 0 ? Math.min(100, Math.round((p.producedM / p.orderedM) * 100)) : 0;
                  return <div key={k} className="mb-1 flex items-center gap-2 text-xs"><span className="w-16 shrink-0 truncate" title={deptName(k)}>{deptName(k)}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded bg-gray-200" role="progressbar" aria-label={deptName(k) + " made"} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><span className="block h-full" style={{ width: pct + "%", background: deptColour(k) }} /></span>
                    <span className="w-9 text-right tabular-nums">{p ? pct + "%" : ""}</span></div>;
                })}
              </td>
            </tr>
          ))}
        </Table>
      )}
      <p className="mt-2 text-xs text-gray-500">Showing {shown.length} of {rows.length} orders loaded (newest first, at most 400). The coloured bars show metres made against metres ordered in each department.</p>
    </div>
  );
}
