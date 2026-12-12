import { useState } from "react";
import { Btn, Field, Notice, inputCls } from "@/components/erp";
import { Dialog } from "../packing/ui";
import { KIND_WORD, placeHold, releaseHold } from "./api";

export function PlaceHoldDialog({ kind = "unit", code = "", onClose, onDone }: { kind?: string; code?: string; onClose: () => void; onDone: () => void }) {
  const [k, setK] = useState(kind), [c, setC] = useState(code), [why, setWhy] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); setErr(""); try { await placeHold(k, c.trim(), why.trim()); onDone(); onClose(); } catch (e: any) { setErr(e.message); setBusy(false); } };
  return (
    <Dialog title="Place a quality hold" onClose={onClose}>
      <div className="space-y-3">
        <Notice>{err}</Notice>
        <Field label="What is held"><select className={inputCls} value={k} onChange={(e) => setK(e.target.value)}>{Object.entries(KIND_WORD).map(([v, w]) => <option key={v} value={v}>{w}</option>)}</select></Field>
        <Field label={k === "unit" ? "Label (scan or type)" : k === "lot" ? "Lot label or lot number" : k === "job" ? "Job number" : "Order number"}><input className={inputCls} value={c} onChange={(e) => setC(e.target.value)} autoFocus /></Field>
        <Field label="Why (required)"><input className={inputCls} value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} /></Field>
        <p className="text-xs text-gray-500">A held box holds every spool inside it. A held yarn lot cannot be issued.</p>
        <div className="flex justify-end gap-2"><Btn kind="plain" onClick={onClose}>Cancel</Btn><Btn disabled={busy || !c.trim() || !why.trim()} onClick={go}>{busy ? "Saving..." : "Place hold"}</Btn></div>
      </div>
    </Dialog>
  );
}

export function ReleaseDialog({ id, label, onClose, onDone }: { id: number; label: string; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState(""), [scrap, setScrap] = useState(false), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); setErr(""); try { await releaseHold(id, note.trim(), scrap); onDone(); onClose(); } catch (e: any) { setErr(e.message); setBusy(false); } };
  return (
    <Dialog title={"Release " + label} onClose={onClose}>
      <div className="space-y-3">
        <Notice>{err}</Notice>
        <Field label="Note (required): what was found, who decided"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} autoFocus /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={scrap} onChange={(e) => setScrap(e.target.checked)} /> Scrap it instead (a spool or box is voided, a yarn lot is written off)</label>
        <div className="flex justify-end gap-2"><Btn kind="plain" onClick={onClose}>Cancel</Btn><Btn kind={scrap ? "danger" : "primary"} disabled={busy || !note.trim()} onClick={go}>{busy ? "Saving..." : scrap ? "Scrap" : "Release"}</Btn></div>
      </div>
    </Dialog>
  );
}
