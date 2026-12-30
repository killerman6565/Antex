import { Fragment, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { PageHead, Btn, Notice, Table, useLoad, fmtDate } from "@/components/erp";
import { axApi, useLookups, useQueryParam, DeptButtons, fmtM, todaySA } from "../shared";
import type { Risk } from "../types";
import { isoDue } from "../orders/dates";
import { StepTracker, STEP_KEYS, type Step } from "../orders/StepTracker";
import { Advanced, useMode } from "../mode";

type Row = { id: number; closedShort?: boolean; notSentM?: number; no: string; customer: string; po: string; due: string | null; stockOrder: boolean; lines: number; depts: string[]; stage: string; risk: Risk; orderedM: number; producedM: number; packedM: number; progressPct: number; overM: number; steps?: { key: string; state: string; late: boolean }[]; lateStep?: string | null };
type Part = { orderedM: number; producedM: number };
type Otif = { days: number; totalPct: number | null; orders: number; rows: { customer: string; orders: number; onTime: number; inFull: number; otif: number; otifPct: number | null }[] };

// The drill-down under an order: its five steps with dates and the late one marked.
function Drill({ id }: { id: number }) {
  const d = useLoad<{ steps: Step[] }>(() => axApi("/orders/" + id), [id]);
  return <div className="p-2">{d.err ? <Notice>{d.err}</Notice> : !d.data ? <span className="text-sm text-gray-500">Loading...</span> : <StepTracker steps={d.data.steps} />}</div>;
}

// The route of an order as chevrons, as in the proposal: done light green, running dark green with its percentage, running and late red, not started grey, not needed left out.
const clip = (first: boolean) => first ? "polygon(0 0, calc(100% - 10px) 0, 100% 50%, calc(100% - 10px) 100%, 0 100%)" : "polygon(0 0, calc(100% - 10px) 0, 100% 50%, calc(100% - 10px) 100%, 0 100%, 10px 50%)";
const NAME: Record<string, string> = { prep: "Prep", main: "Main", finishing: "Finish", packing: "Pack", dispatch: "Send" };
function Route({ r }: { r: Row }) {
  const steps = (r.steps || []).filter((x) => x.state !== "na"); const pctOf = (k: string) => { const v = k === "main" ? r.producedM : k === "packing" ? r.packedM : null; return v === null || !(r.orderedM > 0) ? null : Math.min(100, Math.round((v / r.orderedM) * 100)); };
  return (
    <span className="flex" role="img" aria-label={"Route: " + steps.map((x) => NAME[x.key] + " " + (x.late && x.state !== "done" ? "late" : x.state)).join(", ")}>
      {steps.map((x, i) => { const late = x.late && x.state !== "done"; const p = x.state === "running" ? pctOf(x.key) : null;
        const cls = late ? "bg-red-600 text-white" : x.state === "done" ? "bg-green-200 text-green-900" : x.state === "running" ? "bg-green-700 text-white" : "bg-gray-200 text-gray-600";
        return <span key={x.key} title={NAME[x.key] + ": " + x.state + (late ? ", late" : "")} className={"-ml-1.5 flex h-7 min-w-[3.6rem] items-center justify-center whitespace-nowrap px-3 text-xs font-semibold first:ml-0 " + cls} style={{ clipPath: clip(i === 0) }}>{NAME[x.key]}{p !== null ? " " + p + "%" : ""}</span>; })}
    </span>
  );
}
const daysBetween = (a: string, b: string) => Math.round((new Date(a + "T00:00:00Z").getTime() - new Date(b + "T00:00:00Z").getTime()) / 86400000);
function StatusChip({ r }: { r: Row }) {
  const due = isoDue(r.due); const over = due && isOpen(r) ? daysBetween(todaySA(), due) : 0;
  const [word, cls] = r.stage === "dispatched" ? (r.closedShort ? ["Closed short", "bg-amber-100 text-amber-900"] : ["Sent", "bg-green-100 text-green-900"]) : r.risk === "late" ? [(over > 0 ? "Late " + over + (over === 1 ? " day" : " days") : "Late") + (r.stage === "packed" ? ", packed, waiting to go" : ""), "bg-red-100 text-red-900"] : r.risk === "at_risk" ? ["Tight", "bg-amber-100 text-amber-900"] : r.stage === "waiting" || r.risk === "no_date" ? ["Planned", "bg-gray-100 text-gray-700"] : ["On time", "bg-green-100 text-green-900"];
  return <span className={"inline-block whitespace-nowrap rounded-md px-2 py-1 text-xs font-bold " + cls}>{word}</span>;
}
const CHEV_HEAD: [string, string][] = [["prep", "Warping and winding"], ["main", "Machines"], ["finishing", "Finishing"], ["packing", "Packing"], ["dispatch", "Despatch"]];
const STAGE_WORD: Record<string, string> = { waiting: "Waiting", planned: "Planned", running: "Running", made: "Made", packed: "Packed", dispatched: "Despatched", cancelled: "Cancelled" };
const isOpen = (r: Row) => r.stage !== "dispatched" && r.stage !== "cancelled";

export default function Orders(_p: any) {
  const [, go] = useLocation();
  const { lookups, deptName, deptColour } = useLookups();
  const [dept, setDept] = useQueryParam("dept");
  const [status, setStatus] = useQueryParam("status", "open");
  const [q, setQ] = useQueryParam("q");
  const [lateStep, setLateStep] = useQueryParam("lateStep");
  const [openId, setOpenId] = useState<number | null>(null);
  const otif = useLoad<Otif>(() => axApi("/orders/otif"), []);
  const [typed, setTyped] = useState(q);
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 300); return () => clearTimeout(t); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed]);

  // Open orders all come in one go (they are what the tiles and the route strip count). Finished orders are only fetched when asked for, a page at a time.
  const [take, setTake] = useState(100);
  const wantPast = (status === "done" || status === "all") && !lateStep;
  const qs = (extra: string) => "?x=1" + (q ? "&q=" + encodeURIComponent(q) : "") + extra;
  const narrow = (d: string) => (d ? "&dept=" + encodeURIComponent(d) : "");
  const openPath = (d: string) => "/orders" + qs("&status=open&limit=5000" + narrow(d) + (lateStep ? "&lateStep=" + encodeURIComponent(lateStep) : ""));
  const pastPath = (d: string) => "/orders" + qs("&withTotal=1&limit=" + take + (status === "done" ? "&status=dispatched" : "") + narrow(d));
  const list = useLoad<Row[]>(() => axApi(openPath(dept)), [q, dept, lateStep]);
  const past = useLoad<{ rows: Row[]; total: number }>(() => (wantPast ? axApi(pastPath(dept)) : Promise.resolve({ rows: [], total: 0 })), [q, dept, status, take, wantPast]);
  // The list gives one total per order. For the per-department strip we ask once for each department (the server then counts only that department's lines).
  const depts = lookups?.departments || [];
  const deptKeys = depts.map((d) => d.key).join(",");
  const parts = useLoad<Record<string, Record<number, Part>>>(async () => {
    const all = await Promise.all(deptKeys.split(",").filter(Boolean).map(async (k) => [k, [...(await axApi<Row[]>(openPath(k))), ...(wantPast ? (await axApi<{ rows: Row[] }>(pastPath(k))).rows : [])]] as const));
    const out: Record<string, Record<number, Part>> = {};
    for (const [k, rows] of all) for (const r of rows) (out[k] ||= {})[r.id] = { orderedM: r.orderedM, producedM: r.producedM };
    return out;
  }, [q, deptKeys, status, take, lateStep]);

  const rows = list.data || [];
  const tiles = useMemo(() => ({ open: rows.filter(isOpen).length, late: rows.filter((r) => isOpen(r) && r.risk === "late").length, risk: rows.filter((r) => isOpen(r) && r.risk === "at_risk").length, unplanned: rows.filter((r) => r.stage === "waiting").length }), [rows]);
  // where the open orders are: an order is at a step when that step is running, or is the next one waiting after the finished steps
  const counts = useMemo(() => { const out: Record<string, { at: number; running: number; late: number }> = Object.fromEntries(CHEV_HEAD.map(([k]) => [k, { at: 0, running: 0, late: 0 }])); for (const r of rows.filter(isOpen)) { const st = (r.steps || []).filter((x) => x.state !== "na"); const next = st.find((x) => x.state !== "done"); for (const x of st) { const c = out[x.key]; if (!c) continue; if (x.state === "running" || (x === next && x.state === "waiting")) { c.at++; if (x.state === "running") c.running++; if (x.late) c.late++; } } } return out; }, [rows]);
  const { mode } = useMode(); const adv = mode === "advanced";
  const pastRows = past.data?.rows || [];
  const shown = status === "all" ? (wantPast ? pastRows : rows) : status === "done" ? [...rows.filter((r) => r.stage === "packed"), ...pastRows] : status === "late" ? rows.filter((r) => isOpen(r) && r.risk === "late") : rows.filter(isOpen);

  const tab = (key: string, label: string) => <button key={key} type="button" aria-pressed={status === key} onClick={() => setStatus(key)} className={"rounded-md border px-3 py-1.5 text-sm font-medium " + (status === key ? "border-primary bg-primary text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50")}>{label}</button>;

  return (
    <div className="p-4">
      <PageHead title="Orders" sub="Every customer order, how far it has got and whether it will be on time.">
        <Btn onClick={() => go("/orders/new")}>New order</Btn>
      </PageHead>
      <Notice>{list.err}</Notice>
      <ol className="mb-3 flex overflow-x-auto" aria-label="Where the open orders are">
        <li className="-mr-1.5 flex min-w-[7.5rem] flex-1 flex-col justify-center py-2 pl-4 pr-6 text-white" style={{ background: "#1b5e20", clipPath: clip(true) }}><span className="text-xs">Orders open</span><span className="text-2xl font-black leading-none">{tiles.open}</span><span className="text-xs text-white">{tiles.unplanned ? tiles.unplanned + " not planned yet" : "all planned"}</span></li>
        {CHEV_HEAD.map(([k, label]) => { const c = counts[k]; return <li key={k} className="-mr-1.5 flex min-w-[7.5rem] flex-1 flex-col justify-center py-2 pl-6 pr-6 text-white" style={{ background: "#2d7d32", clipPath: clip(false) }}><span className="text-xs">{label}</span><span className="text-2xl font-black leading-none">{c.at}</span><span className="text-xs text-white">{k === "main" ? c.running + " running, " : ""}<span className={c.late ? "font-bold text-amber-100" : ""}>{c.late} late</span></span></li>; })}
      </ol>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <DeptButtons value={dept} onChange={setDept} departments={depts} />
        <div className="inline-flex gap-1" role="group" aria-label="Status">{tab("open", "Open")}{tab("late", "Late")}{tab("done", "Done")}{tab("all", "All")}</div>
        <label className="text-sm">Stuck at <select value={lateStep} onChange={(e) => setLateStep(e.target.value)} className="rounded border border-gray-300 px-2 py-1.5 text-sm"><option value="">Any step</option>{STEP_KEYS.map(([k, n]) => <option key={k} value={k}>Late at {n.toLowerCase()}</option>)}</select></label>
        <label className="ml-auto text-sm"><span className="sr-only">Search orders</span>
          <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Customer, order no, product or PO" className="w-72 rounded border border-gray-300 px-2 py-1.5 text-sm focus:border-primary focus:outline-none" />
        </label>
      </div>
      <Advanced>
        <div className="mb-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3">
          <h2 className="text-sm font-semibold">On time in full, last {otif.data?.days || 180} days{otif.data?.totalPct !== null && otif.data?.totalPct !== undefined ? ": " + otif.data.totalPct + "% of " + otif.data.orders + " orders" : ""}</h2>
          <p className="text-xs text-gray-500">An order counts when at least 98% of the metres left on or before the due date. Orders due by today, not stock orders.</p>
          {otif.data && otif.data.rows.length ? <Table head={["Customer", "Orders", "In full", "On time", "On time in full"]} empty="">{otif.data.rows.map((c) => <tr key={c.customer} className="border-t border-gray-100"><td className="p-2">{c.customer}</td><td className="p-2">{c.orders}</td><td className="p-2">{c.inFull}</td><td className="p-2">{c.onTime}</td><td className={"p-2 font-medium " + ((c.otifPct ?? 100) < 80 ? "text-red-700" : "")}>{c.otifPct}%</td></tr>)}</Table> : <p className="mt-1 text-sm text-gray-500">{otif.data ? "No orders were due in this period." : "Loading..."}</p>}
        </div>
      </Advanced>
      {!list.data && !list.err ? <p className="text-sm text-gray-500">Loading orders...</p> : (
        <Table head={["Order", "Customer", "Due", "Metres", "Route", "Status", ...(adv ? ["Departments"] : [])]} empty="No orders match. Change the filters or add a new order.">
          {shown.map((r) => (
            <Fragment key={r.id}>
            <tr className="cursor-pointer border-t border-gray-100 hover:bg-gray-50" onClick={() => go("/orders/" + r.id)}>
              <td className="p-2 font-medium"><a href={"/orders/" + r.id} className="text-primary underline" onClick={(e) => { e.preventDefault(); e.stopPropagation(); go("/orders/" + r.id); }}>{r.no}</a>{r.po ? <div className="text-xs font-normal text-gray-500">PO {r.po}</div> : null}</td>
              <td className="p-2">{r.stockOrder ? "Stock order" : r.customer}<div className="text-xs text-gray-500">{r.lines} line{r.lines === 1 ? "" : "s"}</div></td>
              <td className="p-2 whitespace-nowrap">{isoDue(r.due) ? fmtDate(isoDue(r.due)) : "No date"}</td>
              <td className="p-2 whitespace-nowrap">{fmtM(r.orderedM)}<div className="text-xs text-gray-500">{fmtM(r.producedM)} made{r.overM > 0 ? ", +" + fmtM(r.overM) + " over" : ""}</div></td>
              <td className="p-2" onClick={(e) => { e.stopPropagation(); setOpenId(openId === r.id ? null : r.id); }}>
                <button type="button" aria-expanded={openId === r.id} aria-label={"Show the steps of order " + r.no} className="rounded p-1 hover:bg-gray-100"><Route r={r} /></button>
                {r.lateStep ? <div className="text-xs font-semibold text-red-700">Late: {r.lateStep}</div> : null}
              </td>
              <td className="p-2"><StatusChip r={r} /></td>
              {adv && <td className="p-2 min-w-[11rem]">
                {r.depts.map((k) => {
                  const p = parts.data?.[k]?.[r.id]; const pct = p && p.orderedM > 0 ? Math.min(100, Math.round((p.producedM / p.orderedM) * 100)) : 0;
                  return <div key={k} className="mb-1 flex items-center gap-2 text-xs"><span className="w-16 shrink-0 truncate" title={deptName(k)}>{deptName(k)}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded bg-gray-200" role="progressbar" aria-label={deptName(k) + " made"} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><span className="block h-full" style={{ width: pct + "%", background: deptColour(k) }} /></span>
                    <span className="w-9 text-right tabular-nums">{p ? pct + "%" : ""}</span></div>;
                })}
              </td>}
            </tr>
            {openId === r.id ? <tr className="bg-gray-50"><td colSpan={7}><Drill id={r.id} /></td></tr> : null}
            </Fragment>
          ))}
        </Table>
      )}
      <Notice>{past.err}</Notice>
      <p className="mt-2 text-xs text-gray-500">Showing {shown.length} orders. Open orders are all here, however old.{wantPast && past.data && pastRows.length < past.data.total ? <> {past.data.total - pastRows.length} older {status === "done" ? "sent orders" : "orders"} are not shown. <button type="button" className="text-primary underline" onClick={() => setTake(take + 200)}>Show more</button></> : null} The coloured bars show metres made against metres ordered in each department.</p>
    </div>
  );
}
