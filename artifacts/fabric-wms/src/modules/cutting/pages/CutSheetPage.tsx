import { useEffect, useState } from "react";
import { Link } from "wouter";
import { cuttingApi, rootApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad, fmtDate, fmtMoney } from "@/components/erp";
import { printCutSheet, printCuttingRecord, printRecutLog } from "@/lib/cuttingForms";

// One cut sheet: where it is (fabric, trims, cutting, closed), the bill of materials, units cut by colour and size, lays by roll, recuts, bundles, and
// closing it with the reconciliation of metres.
const STATUS: Record<string, string> = { DRAFT: "pending", ISSUED: "issued", CLOSED: "closed" };
export default function CutSheetPage({ id }: { id: string }) {
  const sh = useLoad(() => cuttingApi<any>("/sheets/" + id), [id]);
  const reasons = useLoad(() => rootApi<any>("/reasons?kind=recut"));
  const d = sh.data;
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const [units, setUnits] = useState<Record<string, { cut: string; perfects: string; rejects: string }>>({});
  useEffect(() => { if (d) setUnits(Object.fromEntries(d.units.map((u: any) => [u.colourwayId + "|" + u.size, { cut: String(u.cut), perfects: String(u.perfects), rejects: String(u.rejects) }]))); }, [d && d.id, d && d.units.map((u: any) => u.cut + "," + u.perfects + "," + u.rejects).join(";")]);
  const act = async (fn: () => Promise<any>, msg: string, then?: (r: any) => void) => { setErr(""); setOk(""); try { const r = await fn(); setOk(msg); if (then) then(r); sh.reload(); } catch (e: any) { setErr(e.message); } };
  const [lay, setLay] = useState({ rollId: "", metres: "", plies: "", marker: "", endPieceM: "", cutBy: "" });
  const [rc, setRc] = useState({ size: "", qty: "", reasonId: "", foundAt: "cutting", fabricM: "", minutes: "", note: "" });
  const [bundleSize, setBundleSize] = useState("12"); const [operator, setOperator] = useState(""); const [closeNote, setCloseNote] = useState("");
  if (sh.err) return <div className="p-6"><Notice>{sh.err}</Notice><Link href="/sheets" className="text-primary underline">Back to cut sheets</Link></div>;
  if (!d) return <div className="p-6 text-sm text-gray-500">Loading...</div>;
  const closed = d.status === "CLOSED", draft = d.status === "DRAFT";
  const colours: string[] = Array.from(new Set(d.units.map((u: any) => u.colour)));
  const sizes: string[] = Array.from(new Set(d.units.map((u: any) => u.size)));
  const rolls = d.lines.flatMap((l: any) => l.issued.map((x: any) => ({ ...x, fabric: l.type })));
  const unitKey = (u: any) => u.colourwayId + "|" + u.size;
  const saveUnits = () => act(() => cuttingApi("/sheets/" + id + "/units", send("PUT", { rows: d.units.map((u: any) => ({ colourwayId: u.colourwayId, size: u.size, cut: Number((units[unitKey(u)] || {}).cut || 0), perfects: Number((units[unitKey(u)] || {}).perfects || 0), rejects: Number((units[unitKey(u)] || {}).rejects || 0) })) })), "Units cut saved and added to the job.");
  const totalCut = d.units.reduce((a: number, u: any) => a + Number((units[unitKey(u)] || { cut: "0" }).cut || 0), 0);
  const addLay = () => act(() => cuttingApi("/sheets/" + id + "/lays", send("POST", { ...lay, metres: Number(lay.metres), plies: Number(lay.plies || 0), endPieceM: Number(lay.endPieceM || 0) })), "Lay recorded.", () => setLay({ ...lay, metres: "", plies: "", endPieceM: "" }));
  const addRecut = () => act(() => cuttingApi("/recuts", send("POST", { ...rc, cutSheetId: Number(id), qty: Number(rc.qty), fabricM: Number(rc.fabricM || 0), minutes: Number(rc.minutes || 0) })), "Recut logged.", () => setRc({ ...rc, size: "", qty: "", fabricM: "", minutes: "", note: "" }));
  // closing: the metres used per fabric line come from the lays; whatever is left of each issued roll goes back as a remnant
  const closePlan = () => {
    const lines = d.lines.map((l: any) => ({ lineIndex: l.index, actualMetres: Math.round(l.issued.reduce((a: number, x: any) => a + x.usedInLays, 0) * 100) / 100 }));
    const returns = d.lines.flatMap((l: any) => l.issued.map((x: any) => ({ rollId: x.rollId, metres: Math.round((x.metres - x.usedInLays) * 100) / 100, reason: "Remnant", note: "Left after cutting" }))).filter((r: any) => r.metres >= 0.5);
    return { lines, returns };
  };
  const close = () => { const p = closePlan(); return act(() => rootApi("/jobs/" + id + "/close", send("POST", { operator, lines: p.lines, returns: p.returns, actualUnitsCut: totalCut, note: closeNote })), "Closed and reconciled."); };
  return (
    <div className="p-4 md:p-6">
      <PageHead title={d.jobNo} sub={d.orderNo + " · " + d.customer + " · " + d.style + " · delivery " + fmtDate(d.due)}>
        <Badge value={STATUS[d.status] || "pending"} /><span className="text-xs text-gray-500">{d.status.toLowerCase()}</span>
        <Btn kind="plain" onClick={() => printCutSheet(d)}>Print cut sheet</Btn><Btn kind="plain" onClick={() => printCuttingRecord(d)}>Cutting record</Btn><Btn kind="plain" onClick={() => printRecutLog(d)}>Recut log</Btn>
      </PageHead>
      <Notice>{err}</Notice><Notice kind="ok">{ok}</Notice>
      <div className="mb-4 flex flex-wrap items-center gap-2" data-testid="sheet-actions">
        {draft && <Link href="~/mms/jobs" className="rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground">Issue fabric (Materials)</Link>}
        {!closed && !d.requisition && d.orderId && <Btn kind="plain" onClick={() => act(() => cuttingApi("/sheets/" + id + "/issue-trims", send("POST", {})), "Trims requisition made.")}>Requisition trims</Btn>}
        {d.requisition && <Link href={"~/trims/requisitions/" + d.requisition.id} className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm">Trims {d.requisition.reqNo} ({d.requisition.status})</Link>}
        {d.status === "ISSUED" && !d.finishedAt && <Btn kind="plain" onClick={() => act(() => cuttingApi("/sheets/" + id + "/finish", send("POST", {})), "Cutting finished.")}>Finish cutting</Btn>}
        {d.startedAt && <span className="text-xs text-gray-500">Started {d.startedAt.replace("T", " ")}{d.finishedAt ? " · finished " + d.finishedAt.replace("T", " ") : ""}{d.cutter ? " · " + d.cutter : ""}</span>}
      </div>
      <h2 className="mb-1 text-sm font-semibold">Bill of materials and fabric</h2>
      <Table head={["Fabric", "Use", "Rating m per garment", "Budget m", "Rolls issued", "Issued m", "Used in lays m", "Actual m"]}>
        {d.lines.map((l: any) => (
          <tr key={l.index} className="border-t border-gray-100"><td className="p-2 font-medium">{l.type}</td><td className="p-2">{l.role}</td><td className="p-2 tabular-nums">{l.rating}</td><td className="p-2 tabular-nums">{l.requiredMetres}</td><td className="p-2">{l.issued.map((x: any) => x.rollId).join(", ") || <span className="text-red-700">Not issued</span>}</td>
            <td className="p-2 tabular-nums">{l.issued.reduce((a: number, x: any) => a + x.metres, 0).toFixed(2)}</td><td className="p-2 tabular-nums">{l.issued.reduce((a: number, x: any) => a + x.usedInLays, 0).toFixed(2)}</td><td className="p-2 tabular-nums">{l.actualMetres ?? ""}</td></tr>
        ))}
      </Table>
      <h2 className="mb-1 mt-5 text-sm font-semibold">Units by colour and size</h2>
      {d.units.length === 0 && <div className="rounded border border-gray-200 bg-white p-3 text-sm text-gray-600" data-testid="no-units">This cut sheet was made on the older Issue by cut sheet screen, so it has no colour and size breakdown. Make cut sheets from a job (Cut sheets, Make a cut sheet from a job) to get one.</div>}
      {d.units.length > 0 && <div className="overflow-x-auto rounded border border-gray-200 bg-white"><table className="w-full text-sm" data-testid="units-table"><thead className="bg-gray-50 text-left text-xs  text-gray-500"><tr><th className="p-2">Colour</th><th className="p-2"></th>{sizes.map((s) => <th key={s} className="p-2">{s}</th>)}<th className="p-2">Total</th></tr></thead>
        <tbody>{colours.map((c) => (["ordered", "cut", "perfects", "rejects"] as const).map((f) => (
          <tr key={c + f} className="border-t border-gray-100"><td className="p-2 font-medium">{f === "ordered" ? c : ""}</td><td className="p-2 text-gray-500">{f[0].toUpperCase() + f.slice(1)}</td>
            {sizes.map((s) => { const u = d.units.find((x: any) => x.colour === c && x.size === s); if (!u) return <td key={s} />; return <td key={s} className="p-1">{f === "ordered" ? <span className="px-2 tabular-nums">{u.ordered}</span> : <input aria-label={f + " " + c + " " + s} type="number" min={0} disabled={closed} className={inputCls + " !w-20"} value={(units[unitKey(u)] || { cut: "", perfects: "", rejects: "" })[f]} onChange={(e) => setUnits({ ...units, [unitKey(u)]: { ...(units[unitKey(u)] || { cut: "0", perfects: "0", rejects: "0" }), [f]: e.target.value } })} />}</td>; })}
            <td className="p-2 tabular-nums font-medium">{d.units.filter((u: any) => u.colour === c).reduce((a: number, u: any) => a + (f === "ordered" ? u.ordered : Number((units[unitKey(u)] || { cut: 0, perfects: 0, rejects: 0 })[f] || 0)), 0)}</td></tr>
        )))}</tbody></table></div>}
      {!closed && d.units.length > 0 && <div className="mt-2"><Btn onClick={saveUnits}>Save units cut</Btn><span className="ml-3 text-xs text-gray-500">Saved units are added to the job's units cut straight away.</span></div>}
      <h2 className="mb-1 mt-5 text-sm font-semibold">Lays</h2>
      {!closed && !draft && (
        <Card className="mb-2"><div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          <Field label="Roll"><select aria-label="Lay roll" className={inputCls} value={lay.rollId} onChange={(e) => setLay({ ...lay, rollId: e.target.value })}><option value="">Choose</option>{rolls.map((r: any) => <option key={r.rollId} value={r.rollId}>{r.rollId} · {(r.metres - r.usedInLays).toFixed(1)} m left</option>)}</select></Field>
          <Field label="Metres used"><input aria-label="Lay metres" type="number" min={0} step="0.01" className={inputCls} value={lay.metres} onChange={(e) => setLay({ ...lay, metres: e.target.value })} /></Field>
          <Field label="Plies"><input type="number" min={0} className={inputCls} value={lay.plies} onChange={(e) => setLay({ ...lay, plies: e.target.value })} /></Field>
          <Field label="Marker"><input className={inputCls} value={lay.marker} onChange={(e) => setLay({ ...lay, marker: e.target.value })} /></Field>
          <Field label="End piece m"><input type="number" min={0} step="0.01" className={inputCls} value={lay.endPieceM} onChange={(e) => setLay({ ...lay, endPieceM: e.target.value })} /></Field>
          <Field label="Cut by"><input className={inputCls} value={lay.cutBy} onChange={(e) => setLay({ ...lay, cutBy: e.target.value })} /></Field>
        </div><div className="mt-2"><Btn onClick={addLay} disabled={!lay.rollId || !lay.metres}>Add lay</Btn></div></Card>
      )}
      <Table head={["Lay", "Marker", "Roll", "Metres used", "Plies", "End piece", "Cut by", ""]} empty={draft ? "Fabric is not issued yet." : "No lays recorded."}>
        {d.lays.map((l: any) => <tr key={l.id} className="border-t border-gray-100" data-testid="lay-row"><td className="p-2">{l.layNo}</td><td className="p-2">{l.marker}</td><td className="p-2 font-mono text-xs">{l.rollId}</td><td className="p-2 tabular-nums">{l.metres}</td><td className="p-2 tabular-nums">{l.plies}</td><td className="p-2 tabular-nums">{l.endPieceM}</td><td className="p-2">{l.cutBy}</td><td className="p-2">{!closed && <button className="text-xs text-red-700 underline" onClick={() => act(() => cuttingApi("/sheets/" + id + "/lays/" + l.id, send("DELETE")), "Lay removed.")}>Remove</button>}</td></tr>)}
      </Table>
      {d.lays.length > 0 && <div className="mt-1 text-xs text-gray-600">Total in lays: {d.layMetres} m</div>}
      <h2 className="mb-1 mt-5 text-sm font-semibold">Recuts</h2>
      {!closed && !draft && (
        <Card className="mb-2"><div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Size"><input aria-label="Recut size" className={inputCls} value={rc.size} onChange={(e) => setRc({ ...rc, size: e.target.value })} /></Field>
          <Field label="Garments"><input aria-label="Recut garments" type="number" min={1} className={inputCls} value={rc.qty} onChange={(e) => setRc({ ...rc, qty: e.target.value })} /></Field>
          <Field label="Reason"><select aria-label="Recut reason" className={inputCls} value={rc.reasonId} onChange={(e) => setRc({ ...rc, reasonId: e.target.value })}><option value="">Choose</option>{(reasons.data ? reasons.data.reasons : []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
          <Field label="Found at"><select className={inputCls} value={rc.foundAt} onChange={(e) => setRc({ ...rc, foundAt: e.target.value })}>{["cutting", "sewing", "examining"].map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Fabric (m)"><input type="number" min={0} step="0.1" className={inputCls} value={rc.fabricM} onChange={(e) => setRc({ ...rc, fabricM: e.target.value })} /></Field>
          <Field label="Minutes"><input type="number" min={0} className={inputCls} value={rc.minutes} onChange={(e) => setRc({ ...rc, minutes: e.target.value })} /></Field>
          <Field label="Note" className="md:col-span-2"><input className={inputCls} value={rc.note} onChange={(e) => setRc({ ...rc, note: e.target.value })} /></Field>
        </div><div className="mt-2"><Btn onClick={addRecut} disabled={!rc.qty || !rc.reasonId}>Log recut</Btn></div></Card>
      )}
      <Table head={["Date", "Size", "Garments", "Reason", "Found at", "Fabric m", "Cost", "Note"]} empty="No recuts on this cut sheet.">
        {d.recuts.map((r: any) => <tr key={r.id} className="border-t border-gray-100"><td className="p-2 tabular-nums">{String(r.at).slice(0, 10)}</td><td className="p-2">{r.size}</td><td className="p-2 tabular-nums">{r.qty}</td><td className="p-2">{r.reason}</td><td className="p-2">{r.foundAt}</td><td className="p-2 tabular-nums">{r.fabricM}</td><td className="p-2 tabular-nums">{fmtMoney(r.cost)}</td><td className="p-2 text-xs">{r.note}</td></tr>)}
      </Table>
      <h2 className="mb-1 mt-5 text-sm font-semibold">Bundles</h2>
      <Card>
        {d.bundleRuns.length > 0 && <div className="mb-2 text-sm">{d.bundleRuns.map((b: any) => <div key={b.id}><Link href={"~/robot/bundles/" + b.id} className="text-primary underline">Run {b.id}</Link> · {b.colour} · {b.bundles} bundles of {b.bundleSize} · {b.units} units</div>)}</div>}
        {d.bundleRuns.length === 0 && !draft && d.units.length > 0 && <div className="flex items-end gap-3"><Field label="Bundle size"><input aria-label="Bundle size" type="number" min={1} className={inputCls + " !w-24"} value={bundleSize} onChange={(e) => setBundleSize(e.target.value)} /></Field><Btn onClick={() => act(() => cuttingApi("/sheets/" + id + "/bundles", send("POST", { bundleSize: Number(bundleSize) })), "Bundles made. Print the tickets on the run page.")}>Make bundles from the units cut</Btn></div>}
        {d.bundleRuns.length === 0 && (draft || d.units.length === 0) && <div className="text-sm text-gray-500">{d.units.length === 0 ? "Bundles are made from the unit breakdown, which this cut sheet does not have." : "Bundles can be made once fabric is issued."}</div>}
      </Card>
      {d.status === "ISSUED" && (
        <Card title="Close and reconcile" className="mt-5">
          <p className="mb-2 text-sm text-gray-600">Metres used come from the lays. What is left of each issued roll goes back to stock as a remnant. Units cut: {totalCut}.</p>
          <div className="mb-2 text-xs text-gray-500">{closePlan().returns.length} roll(s) will be returned, {closePlan().returns.reduce((a: number, r: any) => a + r.metres, 0).toFixed(2)} m in total.</div>
          <div className="flex flex-wrap items-end gap-3"><Field label="Closed by"><input aria-label="Closed by" className={inputCls + " !w-56"} value={operator} onChange={(e) => setOperator(e.target.value)} /></Field><Field label="Note"><input className={inputCls + " !w-72"} value={closeNote} onChange={(e) => setCloseNote(e.target.value)} /></Field><Btn onClick={close} disabled={!operator.trim() || d.lays.length === 0}>Close cut sheet</Btn></div>
          {d.lays.length === 0 && <p className="mt-2 text-xs text-gray-500">Record the lays first so the metres used are known.</p>}
        </Card>
      )}
      {closed && d.reconciliation && (
        <Card title="Reconciliation" className="mt-5"><div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-6" data-testid="reconciliation">
          {([["Issued", d.reconciliation.issued], ["Used", d.reconciliation.used], ["Returned", d.reconciliation.returned], ["Unaccounted", d.reconciliation.unaccounted], ["Budget", d.reconciliation.planned], ["Theoretical", d.reconciliation.theoretical]] as [string, number][]).map(([k, v]) => <div key={k}><div className="text-xs  text-gray-500">{k}</div><div className={"text-lg font-semibold " + (k === "Unaccounted" && Math.abs(v) > 0.05 ? "text-red-700" : "")}>{v} m</div></div>)}
        </div></Card>
      )}
    </div>
  );
}
