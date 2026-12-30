import { useEffect, useState } from "react";
import { useConfirm } from "@/components/confirm";
import { issueYarn } from "./issue";
import { Btn, Field, Notice, inputCls } from "@/components/erp";
import { axApi, fmtKg, fmtNum, send } from "../shared";
import { Modal, useDebounced } from "../reports/kit";
import { Advanced, useMode } from "../mode";
import { printLotLabels } from "./label";

// The five things the store does with raw material: receive (and print the label), issue, return, count.
export type Lot = { id: number; label: string; lot: string; qty: number; qtyIn: number; location: string; supplier: string; po: string; status: string; receivedAt: string; dyeLot?: string; pricePerKg?: number | null; deliveryNote?: string; heldReason?: string | null };
export type Mat = { code: string; name: string; supplier?: string };
const kgOk = (s: string) => { const n = Number(s.replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : null; };

function Actions({ busy, label, onClose, disabled }: { busy: boolean; label: string; onClose: () => void; disabled?: boolean }) {
  return <div className="mt-4 flex justify-end gap-2"><Btn type="button" kind="plain" onClick={onClose}>Cancel</Btn><Btn type="submit" disabled={busy || disabled}>{busy ? "Saving..." : label}</Btn></div>;
}

// ---------------------------------------------------------------- receive
export function ReceiveDialog({ preset, locations, labelSize, onClose, onDone }: { preset?: Mat; locations: string[]; labelSize: string; onClose: () => void; onDone: () => void }) {
  const [mat, setMat] = useState<Mat | null>(preset || null); const [q, setQ] = useState(""); const dq = useDebounced(q);
  const [found, setFound] = useState<Mat[]>([]); const [supplier, setSupplier] = useState(preset?.supplier || ""); const [lot, setLot] = useState(""); const [kg, setKg] = useState("");
  const [loc, setLoc] = useState(locations[0] || "Raw store"); const [po, setPo] = useState(""); const [price, setPrice] = useState("");
  const [dyeLot, setDyeLot] = useState(""); const [dn, setDn] = useState(""); const [inspect, setInspect] = useState(false); const [visual, setVisual] = useState("pass"); const [count, setCount] = useState("pass"); const [dnKg, setDnKg] = useState(""); const { mode } = useMode();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [done, setDone] = useState<{ label: string; lot: string; qty: number; code: string; name: string; status: string; problems: string[] } | null>(null);
  const [copies, setCopies] = useState("1"); const [printErr, setPrintErr] = useState("");
  const [scan, setScan] = useState(""); const [scanMsg, setScanMsg] = useState("");
  // scan the material's code, or a lot label already in the store: the material and supplier fill in, and only the weight and the new lot are left
  const readScan = async () => {
    const code = scan.trim(); setScan(""); if (!code) return;
    try {
      const lot = await axApi<any>("/units/scan/" + encodeURIComponent(code)).catch(() => null);
      const found = lot?.type === "lot" ? lot.lot.code : code;
      const d = await axApi<any>("/materials/" + encodeURIComponent(found));
      const m: Mat = d.material || d; setMat(m); setSupplier(m.supplier || ""); setScanMsg("");
      window.setTimeout(() => document.getElementById("rcv-kg")?.focus(), 0);
    } catch { setScanMsg("Nothing matches " + code + ". Type the material name below, or add the material first."); }
  };
  useEffect(() => { if (mat || dq.trim().length < 2) { setFound([]); return; } let live = true; axApi<any>("/materials?show=all&limit=8&q=" + encodeURIComponent(dq.trim())).then((r) => { if (live) setFound(r.rows); }).catch(() => {}); return () => { live = false; }; }, [dq, mat]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    const qty = kgOk(kg); if (!mat) return setErr("Choose the material first."); if (qty === null) return setErr("Enter the weight received in kg.");
    const p = price.trim() ? kgOk(price) : null; if (price.trim() && p === null) return setErr("The price must be a number, or leave it empty.");
    setBusy(true);
    try {
      const adv = mode === "advanced"; const dk = dnKg.trim() ? kgOk(dnKg) : null; if (adv && inspect && dnKg.trim() && dk === null) { setBusy(false); return setErr("The delivery note kg must be a number, or leave it empty."); }
      const r = await axApi<any>("/materials/receive", send("POST", { code: mat.code, qty, lot: lot.trim(), location: loc, supplier: supplier.trim(), po: po.trim(), price: p ?? undefined,
        ...(adv ? { dyeLot: dyeLot.trim(), deliveryNote: dn.trim(), inspection: inspect ? { visual, count, deliveryKg: dk ?? undefined } : undefined } : {}) }));
      setDone({ label: r.label, lot: r.lot, qty, code: mat.code, name: mat.name, status: r.status, problems: r.problems || [] }); onDone();
    } catch (x: any) { setErr(x.message); }
    setBusy(false);
  };
  if (done) {
    const print = () => { setPrintErr(""); const n = Math.max(1, Math.floor(Number(copies) || 1)); if (!printLotLabels({ label: done.label, code: done.code, name: done.name, lot: done.lot, dyeLot: dyeLot.trim(), kg: done.qty, supplier, location: loc, receivedAt: new Date().toISOString() }, n, labelSize)) setPrintErr("The print window was blocked. Allow pop-ups for this site and try again."); };
    return (
      <Modal title="Received" onClose={onClose}>
        <p className="text-sm"><strong>{fmtKg(done.qty, 1)}</strong> of {done.name} is {done.status === "quarantine" ? "in quarantine" : "in stock"} as lot <strong>{done.lot}</strong> (label {done.label}).</p>
        {done.status === "quarantine" && <div className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900"><strong>Incoming inspection failed.</strong> It cannot be issued until a supervisor releases it or sends it back (Purchasing, Quarantine).{done.problems.map((x) => <div key={x}>{x}</div>)}</div>}
        <p className="mt-2 text-xs text-gray-500">Print a label for each pallet or carton and stick it on. Label size: {labelSize.replace("x", " x ")} mm.</p>
        <div className="mt-3 flex flex-wrap items-end gap-3"><Field label="Copies" className="w-24"><input className={inputCls} type="number" min={1} max={50} value={copies} onChange={(e) => setCopies(e.target.value)} /></Field><Btn type="button" onClick={print}>Print label</Btn></div>
        <Notice>{printErr}</Notice>
        <div className="mt-4 flex justify-end"><Btn kind="plain" type="button" onClick={onClose}>Done</Btn></div>
      </Modal>
    );
  }
  return (
    <Modal title="Receive raw material" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Notice>{err}</Notice>
        {mat ? (
          <div className="flex items-center justify-between rounded border border-gray-200 bg-gray-50 p-2 text-sm"><span><strong>{mat.name}</strong><span className="block text-xs text-gray-500">{mat.code}</span></span>{!preset && <button type="button" className="text-xs underline" onClick={() => setMat(null)}>Change</button>}</div>
        ) : (
          <div>
            <Field label="Scan a material code or a lot label"><input className={inputCls} value={scan} autoFocus autoComplete="off" onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void readScan(); } }} /></Field>
            {scanMsg && <p className="mb-2 text-xs text-amber-800" role="status">{scanMsg}</p>}
            <Field label="Material (type at least two letters of the code or name)"><input className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" /></Field>
            {found.length > 0 && <ul className="mt-1 max-h-48 overflow-auto rounded border border-gray-200">{found.map((m) => <li key={m.code}><button type="button" className="block w-full px-2 py-1.5 text-left text-sm hover:bg-gray-50" onClick={() => { setMat(m); setSupplier(m.supplier || ""); }}>{m.name}</button></li>)}</ul>}
            {dq.trim().length >= 2 && !found.length && <p className="mt-1 text-xs text-gray-500">Nothing matches. A new material has to be added first.</p>}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Weight received (kg)"><input id="rcv-kg" className={inputCls} inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} /></Field>
          <Field label="Supplier"><input className={inputCls} value={supplier} onChange={(e) => setSupplier(e.target.value)} /></Field>
          <Field label="Supplier lot number (blank uses the label number)"><input className={inputCls} value={lot} onChange={(e) => setLot(e.target.value)} /></Field>
          <Field label="Location"><select className={inputCls} value={loc} onChange={(e) => setLoc(e.target.value)}>{locations.map((l) => <option key={l}>{l}</option>)}</select></Field>
          <Field label="Purchase order (optional)"><input className={inputCls} value={po} onChange={(e) => setPo(e.target.value)} /></Field>
          <Field label="Price per kg in rand (optional)"><input className={inputCls} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
          <Advanced>
            <Field label="Dye lot (optional)"><input className={inputCls} value={dyeLot} onChange={(e) => setDyeLot(e.target.value)} /></Field>
            <Field label="Delivery note number (optional)"><input className={inputCls} value={dn} onChange={(e) => setDn(e.target.value)} /></Field>
          </Advanced>
        </div>
        <Advanced>
          <div className="rounded border border-gray-200 p-2">
            <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={inspect} onChange={(e) => setInspect(e.target.checked)} /> Check this delivery now (incoming inspection)</label>
            {inspect && (
              <div className="mt-2 grid gap-3 sm:grid-cols-3">
                <Field label="Looks right (visual)"><select className={inputCls} value={visual} onChange={(e) => setVisual(e.target.value)}><option value="pass">Pass</option><option value="fail">Fail</option></select></Field>
                <Field label="Cartons counted"><select className={inputCls} value={count} onChange={(e) => setCount(e.target.value)}><option value="pass">Matches</option><option value="fail">Does not match</option></select></Field>
                <Field label="Kg on the delivery note"><input className={inputCls} inputMode="decimal" value={dnKg} onChange={(e) => setDnKg(e.target.value)} /></Field>
                <p className="text-xs text-gray-500 sm:col-span-3">A fail, or a weighed kg that is off the delivery note by more than the tolerance, puts the lot in quarantine until a supervisor decides.</p>
              </div>
            )}
          </div>
        </Advanced>
        <Actions busy={busy} label="Receive" onClose={onClose} />
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- issue (oldest lots first unless a lot is chosen)
export function IssueDialog({ mat, lots, jobs, onClose, onDone }: { mat: Mat; lots: Lot[]; jobs: { id: number; no: string; productCode: string; customer: string; metres: number }[]; onClose: () => void; onDone: () => void }) {
  const [jobId, setJobId] = useState(""); const [machine, setMachine] = useState(""); const [kg, setKg] = useState(""); const [lotId, setLotId] = useState(""); const [dyeLot, setDyeLot] = useState(""); const [one, setOne] = useState(false); const { mode } = useMode(); const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [used, setUsed] = useState<{ lot: string; dyeLot?: string; kg: number }[] | null>(null); const { ask: sure, dialog } = useConfirm();
  const avail = lots.filter((l) => l.status === "in_stock" && l.qty > 0 && !l.heldReason);
  const dyes = [...new Set(avail.map((l) => l.dyeLot || "").filter(Boolean))];
  const total = avail.reduce((s, l) => s + l.qty, 0);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); const qty = kgOk(kg);
    if (qty === null) return setErr("Enter the kg to issue."); if (qty > (lotId ? avail.find((l) => String(l.id) === lotId)?.qty || 0 : total) + 1e-9) return setErr("There is not that much on hand" + (lotId ? " in that lot." : ": " + fmtKg(total, 1) + "."));
    if (!jobId && !machine.trim()) return setErr("Choose the job, or write the machine it goes to.");
    setBusy(true);
    try { const r = await issueYarn(sure, { code: mat.code, qty, jobId: jobId || undefined, machine: machine.trim(), lotId: lotId || undefined, ...(mode === "advanced" ? { dyeLot: dyeLot || undefined, oneDyeLot: one || undefined } : {}) }); if (r) { setUsed(r.lots); onDone(); } } catch (x: any) { setErr(x.message); }
    setBusy(false);
  };
  if (used) return (
    <Modal title="Issued" onClose={onClose}>
      <p className="text-sm">Taken from these lots:</p>
      <ul className="mt-2 space-y-1 text-sm">{used.map((u) => <li key={u.lot} className="flex justify-between rounded border border-gray-200 px-2 py-1"><span>{u.lot}{u.dyeLot ? " (dye lot " + u.dyeLot + ")" : ""}</span><span className="tabular-nums">{fmtKg(u.kg, 2)}</span></li>)}</ul>
      <div className="mt-4 flex justify-end"><Btn type="button" kind="plain" onClick={onClose}>Done</Btn></div>
    </Modal>
  );
  return (
    <Modal title={"Issue " + mat.name} onClose={onClose}>
      {dialog}
      <form onSubmit={submit} className="space-y-3">
        <Notice>{err}</Notice>
        <p className="text-sm text-gray-600">On hand: <strong>{fmtKg(total, 1)}</strong> in {avail.length} lot{avail.length === 1 ? "" : "s"}.</p>
        <Field label="Job"><select className={inputCls} value={jobId} onChange={(e) => setJobId(e.target.value)}><option value="">No job (write the machine below)</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.no} | {j.productCode} | {j.customer || "Stock"} | {fmtNum(j.metres)} m</option>)}</select></Field>
        {!jobId && <Field label="Machine"><input className={inputCls} value={machine} onChange={(e) => setMachine(e.target.value)} /></Field>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Kg to issue"><input className={inputCls} inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} /></Field>
          <Field label="Lot"><select className={inputCls} value={lotId} onChange={(e) => setLotId(e.target.value)}><option value="">Oldest first</option>{avail.map((l) => <option key={l.id} value={l.id}>{l.lot}{l.dyeLot ? " | dye lot " + l.dyeLot : ""} ({fmtKg(l.qty, 1)})</option>)}</select></Field>
        </div>
        <Advanced>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Dye lot (optional)"><select className={inputCls} value={dyeLot} disabled={one} onChange={(e) => setDyeLot(e.target.value)}><option value="">Any dye lot</option>{dyes.map((d) => <option key={d}>{d}</option>)}</select></Field>
            <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={one} onChange={(e) => { setOne(e.target.checked); if (e.target.checked) setDyeLot(""); }} /> Take it all from one dye lot (so the order does not mix shades)</label>
          </div>
        </Advanced>
        <Actions busy={busy} label="Issue" onClose={onClose} disabled={!avail.length} />
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- return a leftover to its lot
export function ReturnDialog({ mat, lots, jobs, onClose, onDone }: { mat: Mat; lots: Lot[]; jobs: { id: number; no: string }[]; onClose: () => void; onDone: () => void }) {
  const [lotId, setLotId] = useState(lots[0] ? String(lots[0].id) : ""); const [kg, setKg] = useState(""); const [jobId, setJobId] = useState(""); const [note, setNote] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [ok, setOk] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); const qty = kgOk(kg); if (!lotId) return setErr("Choose the lot it came from."); if (qty === null) return setErr("Enter the kg returned.");
    setBusy(true); try { await axApi("/materials/return", send("POST", { lotId, qty, jobId: jobId || undefined, note: note.trim() })); setOk(true); onDone(); } catch (x: any) { setErr(x.message); } setBusy(false);
  };
  if (ok) return <Modal title="Returned" onClose={onClose}><p className="text-sm">{fmtKg(Number(kg.replace(",", ".")), 2)} of {mat.name} is back in stock.</p><div className="mt-4 flex justify-end"><Btn type="button" kind="plain" onClick={onClose}>Done</Btn></div></Modal>;
  return (
    <Modal title={"Return " + mat.name} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Notice>{err}</Notice>
        <Field label="Back into lot"><select className={inputCls} value={lotId} onChange={(e) => setLotId(e.target.value)}>{lots.map((l) => <option key={l.id} value={l.id}>{l.lot} ({fmtKg(l.qty, 1)} now, {l.status === "empty" ? "empty" : l.location})</option>)}</select></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Kg returned"><input className={inputCls} inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} /></Field>
          <Field label="From job (optional)"><select className={inputCls} value={jobId} onChange={(e) => setJobId(e.target.value)}><option value="">Not linked to a job</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.no}</option>)}</select></Field>
        </div>
        <Field label="Note (optional)"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Actions busy={busy} label="Return to stock" onClose={onClose} disabled={!lots.length} />
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- stock count: type what you counted for each lot, review the differences, then confirm
export function CountDialog({ mat, lots, onClose, onDone }: { mat: Mat; lots: Lot[]; onClose: () => void; onDone: () => void }) {
  const open = lots.filter((l) => l.status !== "quarantine" && !l.heldReason);
  const [vals, setVals] = useState<Record<number, string>>({}); const [review, setReview] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [saved, setSaved] = useState<number | null>(null);
  const counted = (l: Lot) => { const s = vals[l.id]; if (s === undefined || s.trim() === "") return null; const n = Number(s.replace(",", ".")); return Number.isFinite(n) && n >= 0 ? n : NaN; };
  const changes = open.map((l) => ({ l, c: counted(l) })).filter((x) => x.c !== null && !Number.isNaN(x.c) && Math.abs((x.c as number) - x.l.qty) >= 0.0005) as { l: Lot; c: number }[];
  const bad = open.some((l) => Number.isNaN(counted(l)));
  const entered = open.filter((l) => counted(l) !== null).length;
  const save = async () => {
    setBusy(true); setErr("");
    try { const r = await axApi<any>("/materials/count", send("POST", { counts: changes.map((x) => ({ lotId: x.l.id, qty: x.c })) })); setSaved(r.changed); onDone(); } catch (x: any) { setErr(x.message); }
    setBusy(false);
  };
  if (saved !== null) return <Modal title="Count saved" onClose={onClose}><p className="text-sm">{saved} lot{saved === 1 ? "" : "s"} changed. Each difference is in the ledger as a count.</p><div className="mt-4 flex justify-end"><Btn type="button" kind="plain" onClick={onClose}>Done</Btn></div></Modal>;
  return (
    <Modal title={"Count " + mat.name} onClose={onClose} wide>
      <Notice>{err}</Notice>
      {!review ? (
        <>
          <p className="mb-2 text-sm text-gray-600">Type the kg you counted for each lot. Leave a lot empty if you did not count it.</p>
          <div className="overflow-x-auto rounded border border-gray-200"><table className="w-full text-sm"><thead className="bg-gray-50 text-left text-xs text-gray-500"><tr><th className="p-2">Lot</th><th className="p-2">Location</th><th className="p-2 text-right">System kg</th><th className="p-2">Counted kg</th><th className="p-2 text-right">Difference</th></tr></thead>
            <tbody>{open.map((l) => { const c = counted(l); const d = c === null || Number.isNaN(c) ? null : c - l.qty; return (
              <tr key={l.id} className="border-t border-gray-100"><td className="p-2">{l.lot}</td><td className="p-2">{l.location}</td><td className="p-2 text-right tabular-nums">{fmtNum(l.qty, 2)}</td>
                <td className="p-2"><input aria-label={"Counted kg for lot " + l.lot} className={inputCls + " !w-28"} inputMode="decimal" value={vals[l.id] ?? ""} onChange={(e) => setVals({ ...vals, [l.id]: e.target.value })} /></td>
                <td className="p-2 text-right tabular-nums">{d === null ? "" : (d > 0 ? "+" : "") + fmtNum(d, 2) + " kg"}</td></tr>); })}
              {!open.length && <tr><td className="p-3 text-gray-500" colSpan={5}>There are no lots to count.</td></tr>}</tbody></table></div>
          {bad && <p className="mt-2 text-sm text-red-700">One of the counts is not a number.</p>}
          <div className="mt-4 flex justify-end gap-2"><Btn type="button" kind="plain" onClick={onClose}>Cancel</Btn><Btn type="button" disabled={bad || !entered} onClick={() => setReview(true)}>Review the differences</Btn></div>
        </>
      ) : (
        <>
          {changes.length ? (
            <>
              <p className="mb-2 text-sm">These lots will change. Check them, then confirm.</p>
              <ul className="space-y-1 text-sm">{changes.map((x) => <li key={x.l.id} className="flex justify-between rounded border border-gray-200 px-2 py-1"><span>{x.l.lot}</span><span className="tabular-nums">{fmtNum(x.l.qty, 2)} kg to {fmtNum(x.c, 2)} kg ({x.c - x.l.qty > 0 ? "+" : ""}{fmtNum(x.c - x.l.qty, 2)})</span></li>)}</ul>
            </>
          ) : <p className="text-sm">Every count matches the system. Nothing needs to change.</p>}
          <div className="mt-4 flex justify-end gap-2"><Btn type="button" kind="plain" onClick={() => setReview(false)}>Back</Btn>{changes.length ? <Btn type="button" disabled={busy} onClick={save}>{busy ? "Saving..." : "Confirm count"}</Btn> : <Btn type="button" onClick={onClose}>Close</Btn>}</div>
        </>
      )}
    </Modal>
  );
}
