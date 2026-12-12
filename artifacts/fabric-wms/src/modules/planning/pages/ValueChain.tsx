import { useRef, useState } from "react";
import { PageHead, Notice, Btn, inputCls, useLoad, fmtDate } from "@/components/erp";
import { JobLink } from "@/components/JobLink";
import { Link } from "wouter";
import { rootApi, send } from "@/lib/erpApi";
import { SortSelect } from "@/components/SortSelect";
import { JobMoveDialog } from "@/components/JobMoveDialog";
import { TriangleAlert } from "lucide-react";

type Job = { progress?: { label: string; done: number; total: number } | null; id: number; orderNo: string; customer: string; style: string; units: number; deliveryDate: string; since: string; ageDays: number | null; colourState: "green" | "amber" | "red"; daysLate: number | null; canConfirm: boolean; shipNo: string };
type Stage = { key: string; label: string; amberDays: number; redDays: number; count: number; units: number; red: number; amber: number; oldestDays: number; jobs: Job[]; more: number };
type Map = { asOf: string; stages: Stage[]; delivered: { id: number; orderNo: string; customer: string; style: string; units: number; deliveredOn: string }[]; deliveredCount: number; totals: { jobs: number; red: number; amber: number; units: number } };

// Where the people who do a stage's work go to do it, and what to call it.
const WORKPLACE: Record<string, [string, string]> = { not_ordered: ["~/purchasing", "Purchasing"], wait_fabric: ["~/purchasing", "Purchasing"], wait_trims: ["~/trims", "Trims"], ready_to_cut: ["~/cutting", "Cutting"], cutting: ["~/cutting", "Cutting"], wait_line: ["~/robot/bundles", "Bundles"], sewing: ["~/robot", "Production"], finishing: ["~/quality", "Quality"], ready_to_ship: ["~/fg/picks", "Pick and pack"], shipped: ["~/fg/shipments", "Shipments"] };
const TONE = { green: "border-l-green-500", amber: "border-l-amber-500", red: "border-l-red-600" } as const;
const WORD = { green: "", amber: "Slow", red: "Stuck" } as const;

// Where every job that has not been delivered is in the factory. The stage comes from the records (orders placed, fabric received, cut sheets, bundles on a line, goods booked in, shipments); the colour says how long it has been there against the time that stage is allowed.
// Delivery is the one thing a person confirms: drag a shipped job to Delivered, or press Delivered on the card.
export default function ValueChain() {
  const d = useLoad<Map>(() => rootApi("/chain/map"), []);
  const [err, setErr] = useState(""); const dragRef = useRef<(Job & { from: string }) | null>(null); const flags = useLoad<Record<string, any>>(() => rootApi("/chain/cp-flags"), []); const [moving, setMoving] = useState<{ id: number; to: string } | null>(null); const [okMsg, setOkMsg] = useState(""); const [cardSort, setCardSort] = useState("urgency"); const [overCol, setOverCol] = useState(""); const [dragging, setDragging] = useState(false); const [over, setOver] = useState(false); const [edit, setEdit] = useState(false);
  const [vals, setVals] = useState<Record<string, { amber: string; red: string }>>({});
  const m = d.data;
  const sortJobs = (l: Job[]) => { if (cardSort === "urgency") return l; const t = (j: Job) => (j.deliveryDate ? new Date(j.deliveryDate).getTime() : Number.MAX_SAFE_INTEGER); return [...l].sort((a, b) => (cardSort === "soonest" ? t(a) - t(b) : cardSort === "newest" ? b.id - a.id : b.units - a.units)); };
  const order = (k: string) => (m ? m.stages.findIndex((x) => x.key === k) : -1);
  const nextOf = (k: string) => { const i = order(k); return m && i >= 0 && i < m.stages.length - 1 && m.stages[i + 1].key !== "shipped" ? m.stages[i + 1].key : m && i >= 0 && i < m.stages.length - 1 ? m.stages[i + 1].key : null; };
  const labelOf = (k: string) => (m ? (m.stages.find((x) => x.key === k) || { label: k }).label : k);
  const confirm = async (j: Job) => { setErr(""); try { await rootApi("/chain/delivered", send("POST", { orderId: j.id })); d.reload(); } catch (e: any) { setErr(e.message); } };
  const saveAllowances = async () => { if (!m) return; setErr(""); try { await rootApi("/chain/stages", send("PUT", { stages: m.stages.map((s) => ({ key: s.key, amberDays: Number((vals[s.key] || { amber: s.amberDays }).amber), redDays: Number((vals[s.key] || { red: s.redDays }).red) })) })); setEdit(false); d.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6" data-testid="value-chain">
      <PageHead title="Job flow" sub="Every job that is not yet delivered, in the stage it is really in. The colour is how long it has been there against the time that stage is allowed: green is fine, amber is slow, red is stuck.">
        <SortSelect label="Cards" value={cardSort} onChange={setCardSort} options={[{ value: "urgency", label: "Most stuck first" }, { value: "soonest", label: "Soonest delivery first" }, { value: "newest", label: "Newest loaded first" }, { value: "biggest", label: "Biggest first" }]} />
        <Link href="~/om/orders/add" className="inline-flex min-h-[36px] items-center rounded border border-green-700 bg-green-700 px-3 text-sm font-medium text-white hover:bg-green-800" data-testid="chain-add-order">Add an order</Link>
        <Btn kind="plain" onClick={() => setEdit(!edit)} data-testid="chain-edit">Time allowed in each stage</Btn>
      </PageHead>
      <Notice>{err || d.err}</Notice><Notice kind="ok">{okMsg}</Notice>
      {m && <div className="mb-3 flex flex-wrap items-center gap-3 text-sm" data-testid="chain-totals">
        <span><b>{m.totals.jobs}</b> jobs, {m.totals.units.toLocaleString("en-ZA")} units</span>
        <span className="rounded-full bg-red-100 px-3 py-1 text-red-800"><b>{m.totals.red}</b> stuck</span>
        <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800"><b>{m.totals.amber}</b> slow</span>
        <span className="text-xs text-gray-500">A job with no records behind it yet is placed by its status, and coloured by how close its delivery date is.</span>
      </div>}
      {edit && m && <div className="mb-4 rounded border border-gray-200 bg-white p-3" data-testid="chain-allowances">
        <div className="mb-2 text-sm font-semibold">Days a job may stay in each stage</div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{m.stages.map((s) => { const v = vals[s.key] || { amber: String(s.amberDays), red: String(s.redDays) }; return (
          <div key={s.key} className="flex items-center gap-2 text-sm"><span className="w-40 truncate" title={s.label}>{s.label}</span>
            <label className="text-xs">Slow after<input className={inputCls + " !w-16"} type="number" min={0} value={v.amber} onChange={(e) => setVals({ ...vals, [s.key]: { ...v, amber: e.target.value } })} aria-label={s.label + " slow after days"} /></label>
            <label className="text-xs">Stuck after<input className={inputCls + " !w-16"} type="number" min={0} value={v.red} onChange={(e) => setVals({ ...vals, [s.key]: { ...v, red: e.target.value } })} aria-label={s.label + " stuck after days"} /></label></div>); })}</div>
        <div className="mt-2"><Btn onClick={saveAllowances} data-testid="chain-save">Save</Btn></div></div>}
      <div className="flex gap-3 overflow-x-auto pb-3" data-testid="chain-board">
        {(m ? m.stages : []).map((s) => (
          <section key={s.key} className={"w-[230px] shrink-0 rounded-lg border bg-gray-50 " + (overCol === s.key ? "border-green-600 bg-green-50" : "border-gray-200")} data-testid={"chain-col-" + s.key} aria-label={s.label}
            onDragOver={(e) => { const dj = dragRef.current; if (dj && order(s.key) > order(dj.from)) { e.preventDefault(); setOverCol(s.key); } }} onDragLeave={() => setOverCol("")}
            onDrop={(e) => { e.preventDefault(); setOverCol(""); const dj = dragRef.current; dragRef.current = null; setDragging(false); if (dj && order(s.key) > order(dj.from)) setMoving({ id: dj.id, to: s.key }); }}>
            <header className="border-b border-gray-200 p-2.5">
              <div className="flex items-baseline justify-between"><h2 className="text-[13px] font-semibold">{s.label}</h2><span className="text-lg font-semibold tabular-nums" data-testid={"chain-count-" + s.key}>{s.count}</span></div>
              <div className="mt-1 flex h-1.5 overflow-hidden rounded bg-gray-200" aria-hidden="true"><div className="bg-green-500" style={{ width: s.count ? ((s.count - s.red - s.amber) / s.count) * 100 + "%" : 0 }} /><div className="bg-amber-500" style={{ width: s.count ? (s.amber / s.count) * 100 + "%" : 0 }} /><div className="bg-red-600" style={{ width: s.count ? (s.red / s.count) * 100 + "%" : 0 }} /></div>
              <div className="mt-1 text-[11px] text-gray-500">{s.units.toLocaleString("en-ZA")} units{s.oldestDays > 0 ? ", oldest " + s.oldestDays + " days" : ""}. Slow after {s.amberDays}, stuck after {s.redDays} days.</div>
            </header>
            <ul className="max-h-[62vh] space-y-2 overflow-y-auto p-2">
              {sortJobs(s.jobs).map((j) => (
                <li key={j.id} draggable onDragStart={(e) => { dragRef.current = { ...j, from: s.key }; setDragging(true); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(j.id)); }} onDragEnd={() => { dragRef.current = null; setDragging(false); setOver(false); }} data-testid="chain-card"
                  className={"rounded border border-gray-200 border-l-4 bg-white p-2 text-xs shadow-sm " + TONE[j.colourState] + " cursor-grab"}>
                  <div className="flex items-center justify-between gap-1"><JobLink id={j.id} no={j.orderNo} className="font-semibold text-primary underline" />{WORD[j.colourState] && <span className={"rounded px-1.5 py-0.5 text-[11px] font-semibold " + (j.colourState === "red" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800")}>{WORD[j.colourState]}</span>}</div>
                  <div className="truncate text-gray-600">{j.customer}</div><div className="truncate text-gray-500">{j.style}, {j.units.toLocaleString("en-ZA")} units</div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-gray-500"><span>{j.ageDays !== null ? j.ageDays + (j.ageDays === 1 ? " day here" : " days here") : "no date yet"}</span><span className={j.daysLate && j.daysLate > 0 ? "font-medium text-red-700" : ""}>due {fmtDate(j.deliveryDate)}{j.daysLate && j.daysLate > 0 ? ", " + j.daysLate + " d late" : ""}</span></div>
                  {j.progress && <div className="mt-1" data-testid="chain-progress" title={j.progress.label + ": " + j.progress.done.toLocaleString("en-ZA") + " of " + j.progress.total.toLocaleString("en-ZA")}><div className="flex justify-between text-[11px] text-gray-500"><span>{j.progress.label}</span><span className="tabular-nums">{j.progress.done.toLocaleString("en-ZA")} / {j.progress.total.toLocaleString("en-ZA")}</span></div><div className="h-1.5 overflow-hidden rounded bg-gray-200"><div className="h-full bg-green-600" style={{ width: Math.round((j.progress.done / j.progress.total) * 100) + "%" }} /></div></div>}
                  {(() => { const f = flags.data ? flags.data[String(j.id)] : null; if (!f) return null; return (
                    <div className="mt-1 border-t border-gray-100 pt-1 text-[11px]" data-testid="chain-path">
                      {f.overdue > 0 ? <div className={f.colour === "red" ? "font-medium text-red-700" : "text-amber-700"}><TriangleAlert className="mr-1 inline h-3.5 w-3.5 align-[-2px]" strokeWidth={1.75} aria-hidden /> {f.overdue} step{f.overdue === 1 ? "" : "s"} overdue{f.worstStep ? ": " + f.worstStep + " (" + f.worstDaysLate + " d)" : ""}</div> : f.nextStep ? <div className="text-gray-500">Next: {f.nextStep}{f.nextDue ? ", due " + fmtDate(f.nextDue) : ""}</div> : null}
                      {f.slipDays > 0 && <div className="text-red-700">Projected {f.slipDays} d after delivery date</div>}
                    </div>); })()}
                  {WORKPLACE[s.key] && <div className="mt-1 flex items-center justify-between text-[11px]"><Link href={WORKPLACE[s.key][0]} className="text-primary underline" data-testid="chain-workplace">Open {WORKPLACE[s.key][1]}</Link><Link href={"~/om/jobs/" + j.id} className="text-gray-500 underline">Job and money</Link></div>}
                  {nextOf(s.key) && <button type="button" onClick={() => setMoving({ id: j.id, to: nextOf(s.key) as string })} className="mt-1.5 min-h-[36px] w-full rounded border border-green-700 text-[12px] font-medium text-green-800 hover:bg-green-50" data-testid="chain-next">Done: move to {labelOf(nextOf(s.key) as string)}</button>}
                  {j.canConfirm && <button type="button" onClick={() => confirm(j)} className="mt-1.5 min-h-[36px] w-full rounded border border-gray-300 text-[12px] hover:bg-gray-50" data-testid="chain-confirm">Delivered</button>}
                </li>
              ))}
              {s.more > 0 && <li className="px-1 text-center text-[11px] text-gray-500">and {s.more} more, oldest are shown first</li>}
              {s.count === 0 && <li className="px-1 py-3 text-center text-[11px] text-gray-400">Nothing here</li>}
            </ul>
          </section>
        ))}
        {m && (
          <section className={"w-[230px] shrink-0 rounded-lg border-2 border-dashed bg-white " + (over ? "border-green-600 bg-green-50" : dragging ? "border-green-500" : "border-gray-300")} data-testid="chain-delivered" aria-label="Delivered"
            onDragOver={(e) => { if (dragRef.current) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const j = dragRef.current; dragRef.current = null; setDragging(false); if (j) confirm(j); }}>
            <header className="border-b border-gray-200 p-2.5"><div className="flex items-baseline justify-between"><h2 className="text-[13px] font-semibold">Delivered</h2><span className="text-lg font-semibold tabular-nums">{m.deliveredCount}</span></div><div className="mt-1 text-[11px] text-gray-500">Drop a shipped job here when the customer has it.</div></header>
            <ul className="max-h-[62vh] space-y-2 overflow-y-auto p-2">{m.delivered.map((j) => <li key={j.id} className="rounded border border-gray-200 bg-gray-50 p-2 text-xs text-gray-600"><JobLink id={j.id} no={j.orderNo} className="font-semibold" /><div className="truncate">{j.customer}</div><div className="text-[11px]">delivered {fmtDate(j.deliveredOn)}</div></li>)}</ul>
          </section>
        )}
      </div>
      {moving && <JobMoveDialog orderId={moving.id} to={moving.to} onClose={() => setMoving(null)} onDone={(msg) => { setMoving(null); setOkMsg(msg); d.reload(); flags.reload(); }} />}
    </div>
  );
}
