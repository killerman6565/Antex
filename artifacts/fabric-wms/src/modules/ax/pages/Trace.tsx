import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { PageHead, Btn, Card, Notice, Table, inputCls } from "@/components/erp";
import { axApi, Stat, fmtDateTime, fmtM, fmtKg } from "../shared";
import { Advanced, useMode } from "../mode";
import { HoldBadge } from "../quality/HoldBadge";
import { PlaceHoldDialog, ReleaseDialog } from "../quality/HoldDialogs";

// Trace: type or scan a spool, box, job, order or yarn lot and walk the chain both ways. Print-friendly (the controls hide on paper).
type T = {
  resolvedAs: "unit" | "job" | "order" | "lot"; code: string; subject: any;
  away?: any[]; jobs: any[]; runs: any[]; orders: any[]; units: any[]; yarn: any[]; dispatches: any[]; rejects: any[]; readings: any[]; holds: any[]; ncrs: any[]; customers: string[]; operators: string[]; machines: string[];
};
// The server answers with resolvedAs; a box is a unit whose subject.unitKind is box. lots and the note are worked out here.
const typeOf = (d: T) => (d.resolvedAs === "unit" && d.subject.unitKind === "box" ? "box" : d.resolvedAs);
const TYPE_WORD: Record<string, string> = { unit: "Spool", box: "Box", job: "Job", order: "Order", lot: "Yarn lot" };
const UNIT_STATUS: Record<string, string> = { stock: "In stock", allocated: "Allocated to an order", dispatched: "Dispatched", transferred: "Sent to another stock place", void: "Scrapped" };

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return <section className="break-inside-avoid rounded-xl border border-gray-200 bg-white shadow-sm"><h2 className="flex items-center gap-2 border-b border-gray-100 px-3 py-2 text-sm font-semibold"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs text-white">{n}</span>{title}</h2><div className="p-3 text-sm">{children}</div></section>;
}

export default function Trace({ code }: { code: string }) {
  const [, go] = useLocation(); const { mode } = useMode();
  const [q, setQ] = useState(code), [d, setD] = useState<T | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const [hold, setHold] = useState<{ kind: string; code: string } | null>(null), [rel, setRel] = useState<{ id: number; label: string } | null>(null);
  const load = async (c: string) => { if (!c) { setD(null); return; } setBusy(true); setErr(""); try { const r = await axApi<T>("/quality/trace/" + encodeURIComponent(c)); setD({ ...r, code: r.code || c }); } catch (e: any) { setD(null); setErr(e.message); } finally { setBusy(false); } };
  useEffect(() => { setQ(code); void load(code); }, [code]);
  const search = (e: React.FormEvent) => { e.preventDefault(); const c = q.trim(); if (c) go("/trace/" + encodeURIComponent(c)); };
  const reload = () => load(code);

  const type = d ? typeOf(d) : "unit";
  const lots = d ? [...new Map(d.yarn.map((y: any) => [y.lotId, y])).values()] : [];
  const focus = d && { kind: d.resolvedAs, code: d.code };
  const reverse = d?.resolvedAs === "lot";
  const csv = () => {
    if (!d) return; const cell = (s: unknown) => '"' + String(s ?? "").replace(/"/g, '""') + '"';
    const rows: unknown[][] = [["Label", "Kind", "Product", "Metres", "Order", "Customer", "Job", "Machine", "Status", "Despatch note"], ...d.units.map((u) => [u.label, u.kind, u.productCode, u.metres, u.orderNo, u.customer, u.jobNo, u.machine, UNIT_STATUS[u.status] || u.status, (d.dispatches.find((x) => x.id === u.dispatchId) || {}).no || ""])];
    const blob = new Blob(["﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "trace-" + d.code + ".csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const dispOf = (u: any) => d?.dispatches.find((x) => x.id === u.dispatchId);
  const held = d ? d.holds.filter((h) => h.status === "held") : [];
  const timeline = d ? [
    ...d.runs.map((r) => ({ at: r.startedAt, t: r.jobNo + " started on " + r.machine + (r.operator ? " by " + r.operator : "") })),
    ...d.readings.map((r) => ({ at: r.at, t: r.name + " " + r.value + " " + r.unit + (r.inLimit ? " ok" : " OUT OF LIMITS") })),
    ...d.rejects.map((r) => ({ at: r.at, t: (r.rework ? "Rework " : "Reject ") + r.kg + " kg: " + r.reason })),
    ...d.holds.map((h) => ({ at: h.heldAt, t: "Hold on " + (h.label || h.kind) + ": " + h.reason })),
    ...d.dispatches.map((x) => ({ at: x.at, t: (x.kind === "transfer" ? "Sent to " + x.customer + " on " : "Despatched on ") + x.no + (x.kind === "transfer" ? "" : " to " + x.customer) })),
    ...(d.away || []).map((x) => ({ at: x.day + "T12:00:00", t: x.place + " balance: " + x.no + " to " + x.customer + " took " + x.qty + " " + x.unit + " of " + x.productCode })),
  ].filter((x) => x.at).sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime()) : [];

  return (
    <div className="mx-auto max-w-6xl p-4">
      <div className="print:hidden"><PageHead title="Trace" sub="Scan or type a spool or box label, a job, an order or a yarn lot number. Follow it forwards to the customer or back to the yarn.">
        {d && <><Btn kind="plain" onClick={() => window.print()}>Print</Btn><Advanced><Btn kind="plain" onClick={csv}>Export units (CSV)</Btn></Advanced></>}
      </PageHead>
      <form onSubmit={search} className="mb-4 flex gap-2" role="search"><label className="sr-only" htmlFor="trace-q">Label, job, order or lot number</label>
        <input id="trace-q" className={inputCls + " max-w-md !py-2 !text-base"} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Scan or type a code" autoFocus autoComplete="off" /><Btn type="submit" disabled={busy || !q.trim()}>{busy ? "Looking..." : "Trace"}</Btn></form></div>
      <Notice>{err}</Notice>
      {!d && !err && !busy && <p className="text-sm text-gray-500">Nothing traced yet. Try a spool label from Finished stock, a job card number or a raw material lot.</p>}
      {d && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-display font-semibold">{TYPE_WORD[type]} {d.code}</h2><div className="print:hidden">{focus && <Btn kind="danger" onClick={() => setHold(focus)}>Place hold on this</Btn>}</div></div>
          {held.map((h) => <div key={h.id} className="flex flex-wrap items-center gap-2"><HoldBadge reason={(h.label || h.kind) + ": " + h.reason} /><Btn kind="plain" className="print:hidden" onClick={() => setRel({ id: h.id, label: h.label || h.kind })}>Release or scrap</Btn></div>)}
          {d.away && d.away.length ? (
            <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950">
              <b>Sold from the {d.away[0].place} balance.</b> These agent notes have taken this product since it was sent there. Which box went on which note is not known, because {d.away[0].place} is kept by quantity.
              <ul className="mt-1 list-disc pl-5">{d.away.map((x, i) => <li key={i}><button type="button" className="text-primary underline" onClick={() => go("/dispatch/" + x.id)}>{x.no}</button> {x.day}, {x.customer}: {x.qty} {x.unit} of {x.productCode}</li>)}</ul>
            </div>
          ) : null}
          {reverse ? (
            <>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-5"><Stat label="Jobs that used it" value={d.jobs.length} /><Stat label="Spools and boxes" value={d.units.length} /><Stat label="Orders" value={d.orders.length} /><Stat label="Customers" value={d.customers.length} /><Stat label="Already despatched" value={d.units.filter((u) => u.status === "dispatched").length} tone={d.units.some((u) => u.status === "dispatched") ? "warn" : undefined} /></div>
              <Card title="Recall: who has it"><Table head={["Customer", "Order", "Spool or box", "Metres", "Where it is"]} empty="No finished goods made from this lot yet.">
                {d.units.map((u) => <tr key={u.id} className="border-t"><td className="px-3 py-1.5">{u.customer || "Stock"}</td><td>{u.orderNo}</td><td><button type="button" className="text-primary underline" onClick={() => go("/trace/" + encodeURIComponent(u.label))}>{u.label}</button></td><td>{fmtM(u.metres)}</td><td>{UNIT_STATUS[u.status] || u.status}{dispOf(u) ? " on " + dispOf(u).no : ""}{u.status === "dispatched" ? "" : u.location ? " (" + u.location + ")" : ""}</td></tr>)}
              </Table></Card>
              <Step n={1} title="The lot"><div>{d.subject.label} · lot {d.subject.lot} · {d.subject.materialName || d.subject.materialCode} · {d.subject.supplier || "no supplier"} · {fmtKg(d.subject.qtyIn)} received, {fmtKg(d.subject.qty)} left · {d.subject.status}{d.subject.dyeLot ? " · dye lot " + d.subject.dyeLot : ""}</div></Step>
              <Step n={2} title="Jobs it was issued to"><div className="space-y-1">{d.jobs.map((j) => <div key={j.id}><button type="button" className="text-primary underline" onClick={() => go("/trace/" + encodeURIComponent(j.no))}>{j.no}</button> · {j.productCode} · {j.machine || "no machine"} · {j.customer} · {j.status}</div>)}{!d.jobs.length && <div className="text-gray-500">Not issued to any job yet.</div>}</div></Step>
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-5"><Stat label="Spools" value={d.units.filter((u) => u.kind === "unit").length} /><Stat label="Metres" value={fmtM(d.units.filter((u) => u.kind === "unit" && u.status !== "void").reduce((s, u) => s + u.metres, 0))} /><Stat label="Yarn lots" value={lots.length} /><Stat label="Rejects" value={fmtKg(d.rejects.reduce((s, r) => s + r.kg, 0))} tone={d.rejects.length ? "warn" : undefined} /><Stat label="Open holds" value={held.length} tone={held.length ? "bad" : undefined} /></div>
              <div className="grid gap-3 md:grid-cols-2">
                <Step n={1} title={(type === "unit" || type === "box") ? "The " + (type === "box" ? "box and what is inside" : "spool") : "Spools and boxes"}>
                  <div className="space-y-1">{d.units.slice(0, mode === "advanced" ? 200 : 8).map((u) => <div key={u.id}><button type="button" className="text-primary underline" onClick={() => go("/trace/" + encodeURIComponent(u.label))}>{u.label}</button> · {u.productCode} · {fmtM(u.metres)} · {UNIT_STATUS[u.status] || u.status}{dispOf(u) ? " on " + dispOf(u).no + " (" + fmtDateTime(dispOf(u).at) + ")" : ""}{u.packedAt ? " · packed " + fmtDateTime(u.packedAt) : ""}</div>)}
                    {d.units.length > 8 && <Advanced otherwise={<div className="text-gray-500">and {d.units.length - 8} more (switch to Advanced to list them)</div>}>{null}</Advanced>}
                    {!d.units.length && <div className="text-gray-500">No finished spools or boxes yet.</div>}</div>
                </Step>
                <Step n={2} title="Job, machine and operator">
                  <div className="space-y-2">{d.jobs.map((j) => <div key={j.id}><button type="button" className="font-medium text-primary underline" onClick={() => go("/trace/" + encodeURIComponent(j.no))}>{j.no}</button> · {j.productCode} · {j.machine || "no machine"} · {fmtM(j.producedM)} of {fmtM(j.metres)} · {j.status}</div>)}
                    {d.runs.map((r, i) => <div key={i} className="text-gray-600">{r.machine}: {r.operator || "no operator named"}, {fmtDateTime(r.startedAt)} to {r.endedAt ? fmtDateTime(r.endedAt) : "still running"}</div>)}
                    {!d.jobs.length && <div className="text-gray-500">No job recorded.</div>}</div>
                </Step>
                <Step n={3} title="Order and customer"><div className="space-y-1">{d.orders.map((o) => <div key={o.id}><button type="button" className="font-medium text-primary underline" onClick={() => go("/trace/" + encodeURIComponent(o.no))}>{o.no}</button> · {o.customer}{o.po ? " · PO " + o.po : ""}{o.due ? " · due " + o.due.slice(0, 10) : ""}</div>)}{!d.orders.length && <div className="text-gray-500">Not made for an order.</div>}</div></Step>
                <Step n={4} title="Raw material issued to the job">
                  <div className="space-y-1">{d.yarn.map((y, i) => <div key={i}><button type="button" className="text-primary underline" onClick={() => go("/trace/" + encodeURIComponent(y.label))}>{y.label}</button> · {y.code} {y.name || ""} · lot {y.lot}{y.dyeLot ? " (dye lot " + y.dyeLot + ")" : ""} · {fmtKg(y.kg)}{y.supplier ? " · " + y.supplier : ""}</div>)}{!d.yarn.length && <div className="text-gray-500">No raw material was issued against this job, so the yarn lot is unknown.</div>}</div>
                  <p className="mt-2 text-xs text-gray-500">Yarn is booked to the job, so every spool from that job shares these lots.</p>
                </Step>
                <Step n={5} title="Holds, rejects and problems">
                  <div className="space-y-1">{d.holds.map((h) => <div key={h.id}>{h.status === "held" ? "■ On hold" : h.status === "scrapped" ? "Scrapped" : "Released"}: {h.label || h.kind} · {h.reason}{h.releaseNote ? " (" + h.releaseNote + ")" : ""}</div>)}
                    {d.rejects.map((r) => <div key={r.id}>{r.rework ? "Rework" : "Reject"} {r.kg} kg · {r.reason} · {fmtDateTime(r.at)}</div>)}
                    {d.ncrs.map((n) => <div key={n.id}>{n.no} · {n.description} · {n.status}</div>)}
                    {!d.holds.length && !d.rejects.length && !d.ncrs.length && <div className="text-gray-500">Nothing recorded against it.</div>}</div>
                </Step>
              </div>
              <Advanced>
                <Card title="Measurements"><Table head={["Check", "Reading", "Limits", "Result", "When", "Who"]} empty="No measurements recorded on these jobs.">{d.readings.map((r) => <tr key={r.id} className="border-t"><td className="px-3 py-1.5">{r.name}</td><td>{r.value} {r.unit}</td><td>{r.min ?? ""} to {r.max ?? ""}</td><td className={r.inLimit ? "text-green-800" : "font-semibold text-red-700"}>{r.inLimit ? "✔ Pass" : "✕ Out of limits"}</td><td>{fmtDateTime(r.at)}</td><td>{r.operator}</td></tr>)}</Table></Card>
                <Card title="Material ledger"><Table head={["Material", "Lot", "Dye lot", "Supplier", "kg", "Job"]} empty="Nothing issued.">{d.yarn.map((y, i) => <tr key={i} className="border-t"><td className="px-3 py-1.5">{y.code}</td><td>{y.label} ({y.lot})</td><td>{y.dyeLot}</td><td>{y.supplier}</td><td>{y.kg}</td><td>{y.jobNo}</td></tr>)}</Table></Card>
                <Card title="Timeline"><ol className="space-y-1 text-sm">{timeline.map((x, i) => <li key={i}><span className="text-gray-500">{fmtDateTime(x.at)}</span> {x.t}</li>)}{!timeline.length && <li className="text-gray-500">No events.</li>}</ol></Card>
              </Advanced>
            </>
          )}
        </div>
      )}
      {hold && <PlaceHoldDialog kind={hold.kind} code={hold.code} onClose={() => setHold(null)} onDone={reload} />}
      {rel && <ReleaseDialog id={rel.id} label={rel.label} onClose={() => setRel(null)} onDone={reload} />}
    </div>
  );
}
