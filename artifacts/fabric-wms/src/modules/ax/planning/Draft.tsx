import { useState } from "react";
import { Btn, Notice } from "@/components/erp";
import { axApi, send, fmtM, fmtDateTime, RISK_COLOUR, RISK_WORD } from "../shared";
import { GLYPH, type PJob } from "./axis";

export type DraftResult = { placed: number; splits: number; late: number; skipped: { no: string; reason: string }[]; preps: number };

// The draft plan for one department: the numbers from the last draft, the draft jobs with a tick box each, and approve or discard.
export default function Draft({ dept, deptName, drafts, result, onDone, onOpen }: { dept: string; deptName: string; drafts: PJob[]; result: DraftResult | null; onDone: (m: string) => void; onOpen: (j: PJob) => void }) {
  const [sel, setSel] = useState<Set<number>>(new Set()), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [ask, setAsk] = useState(false);
  const mains = drafts.filter((d) => d.kind === "main"), preps = drafts.length - mains.length, late = mains.filter((d) => d.risk === "late").length;
  const go = async (path: string, body: Record<string, unknown>, text: (r: any) => string) => { setBusy(true); setErr(""); try { const r = await axApi(path, send("POST", body)); setSel(new Set()); setAsk(false); onDone(text(r)); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  if (!mains.length && !result) return null;
  return (
    <section aria-label="Draft plan" className="rounded border-2 border-dotted border-primary bg-white p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Draft plan for {deptName}</h2>
        <span className="text-xs text-gray-600">{mains.length} {mains.length === 1 ? "job" : "jobs"}{preps ? " and " + preps + (preps === 1 ? " prep job" : " prep jobs") : ""}{result ? ", " + result.splits + " split across machines" : ""}, {late} would be late</span>
        <span className="flex-1" />
        <Btn disabled={busy || !mains.length} onClick={() => go("/plan/approve", { dept }, (r) => r.approved + " draft jobs approved.")}>Approve all</Btn>
        <Btn kind="plain" disabled={busy || !sel.size} onClick={() => go("/plan/approve", { dept, ids: [...sel] }, (r) => r.approved + " draft jobs approved.")}>Approve selected ({sel.size})</Btn>
        {ask ? <span className="flex items-center gap-2 text-xs">Discard every draft job?<Btn kind="danger" disabled={busy} onClick={() => go("/plan/discard", { dept }, (r) => r.discarded + " draft jobs discarded. They are back in the queue.")}>Yes, discard</Btn><Btn kind="plain" onClick={() => setAsk(false)}>No</Btn></span> : <Btn kind="danger" disabled={busy || !mains.length} onClick={() => setAsk(true)}>Discard drafts</Btn>}
      </div>
      <Notice>{err}</Notice>
      {result && result.late > 0 && <p className="mt-2 rounded border border-red-300 bg-red-50 p-2 text-xs text-red-800">{result.late} {result.late === 1 ? "job" : "jobs"} would still finish late on the best machine found. Look at the red tiles, or reshuffle and add heads.</p>}
      {result && result.skipped.length > 0 && <div className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900"><div className="font-medium">{result.skipped.length} {result.skipped.length === 1 ? "job was" : "jobs were"} skipped and stay in the queue:</div><ul className="list-disc pl-5">{result.skipped.map((s) => <li key={s.no}>{s.no}: {s.reason}</li>)}</ul></div>}
      {mains.length > 0 && <ul className="mt-2 max-h-48 divide-y divide-gray-100 overflow-auto text-xs">
        {mains.map((d) => <li key={d.id} className="flex items-center gap-2 py-1">
          <input type="checkbox" aria-label={"Select " + d.no} checked={sel.has(d.id)} onChange={(e) => setSel((s) => { const n = new Set(s); if (e.target.checked) n.add(d.id); else n.delete(d.id); return n; })} />
          <button type="button" className="font-semibold text-primary hover:underline" onClick={() => onOpen(d)}>{d.no}</button>
          <span className="min-w-0 flex-1 truncate">{d.customer} · {d.productCode} · {fmtM(d.metres)}</span>
          <span>{d.machine}</span><span className="text-gray-500">ends {fmtDateTime(d.plannedEnd)}</span>
          <span className="font-medium" style={{ color: RISK_COLOUR[d.risk] }}>{GLYPH[d.risk]} {RISK_WORD[d.risk]}</span>
        </li>)}
      </ul>}
    </section>
  );
}
