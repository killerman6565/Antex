import { useState } from "react";
import { qualityApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Btn, Table, Card, inputCls, useLoad } from "@/components/erp";

// Supplier and contractor quality: a weighted score from the receiving checks, the fabric inspection points per roll and the visits; the visit and action log; fabric roll inspections.
export default function Suppliers() {
  const d = useLoad<any[]>(() => qualityApi("/suppliers"), []); const visits = useLoad<any[]>(() => qualityApi("/visits"), []); const rolls = useLoad<any[]>(() => qualityApi("/roll-inspections"), []);
  const [v, setV] = useState({ vendorId: "", kind: "supplier", score: "", defectsFound: "", notes: "", action: "", owner: "" });
  const [r, setR] = useState({ supplier: "", rollId: "", points: "", lengthM: "", widthCm: "150", widthOk: true, shadeOk: true, certificate: false });
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const saveVisit = async () => { setErr(""); setOk(""); try { await qualityApi("/visits", send("POST", { ...v, score: v.score === "" ? null : Number(v.score), defectsFound: Number(v.defectsFound) || 0 })); setOk("Visit saved."); setV({ ...v, notes: "", action: "", score: "", defectsFound: "" }); visits.reload(); d.reload(); } catch (e: any) { setErr(e.message); } };
  const saveRoll = async () => { setErr(""); setOk(""); try { const x = await qualityApi<any>("/roll-inspections", send("POST", { ...r, points: Number(r.points), lengthM: Number(r.lengthM), widthCm: Number(r.widthCm) })); setOk("Roll inspected: " + x.pointsPer100SqYd + " points per 100 square yards, grade " + x.grade + "."); rolls.reload(); d.reload(); } catch (e: any) { setErr(e.message); } };
  const vendors = d.data || [];
  return (
    <div className="p-4 md:p-6" data-testid="supplier-quality">
      <PageHead title="Supplier and contractor quality" sub="A score out of 100 from how deliveries pass their checks, the count against the delivery note, fabric inspection points per roll and the visits. Delivery and price are on the Purchasing scorecard, which shows this score too." />
      {(d.err || err) && <Notice>{d.err || err}</Notice>}{ok && <Notice kind="ok">{ok}</Notice>}
      <Table head={["Supplier", "Checks", "Passed", "Count right", "Rolls", "Points per 100 sq yd", "Visits", "Visit score", "Quality score"]} empty="Nothing recorded yet.">
        {vendors.map((x) => <tr key={x.vendorId} className="border-t border-gray-100" data-testid="supplier-row"><td className="p-2 font-medium">{x.name}<div className="text-[11px] text-gray-500">{x.kind}</div></td><td className="p-2 tabular-nums">{x.deliveriesChecked}</td><td className="p-2 tabular-nums">{x.inspectionPassPct === null ? "" : x.inspectionPassPct + "%"}</td><td className="p-2 tabular-nums">{x.countAccuracyPct === null ? "" : x.countAccuracyPct + "%"}</td><td className="p-2 tabular-nums">{x.rollsInspected}</td><td className="p-2 tabular-nums">{x.pointsPer100SqYd ?? ""}</td><td className="p-2 tabular-nums">{x.visits}</td><td className="p-2 tabular-nums">{x.visitScore ?? ""}</td><td className="p-2 font-semibold tabular-nums">{x.qualityScore === null ? "" : x.qualityScore}</td></tr>)}
      </Table>
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Card title="Log a visit">
          <div className="grid gap-2 md:grid-cols-2"><select className={inputCls} value={v.vendorId} onChange={(e) => setV({ ...v, vendorId: e.target.value })} aria-label="Supplier or contractor"><option value="">Supplier or contractor</option>{vendors.map((x) => <option key={x.vendorId} value={x.vendorId}>{x.name}</option>)}</select><select className={inputCls} value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })} aria-label="Kind"><option value="supplier">Supplier visit</option><option value="contractor">Contractor weekly quality visit</option></select>
            <input className={inputCls} type="number" min={1} max={5} placeholder="Score 1 to 5" value={v.score} onChange={(e) => setV({ ...v, score: e.target.value })} aria-label="Visit score" /><input className={inputCls} type="number" min={0} placeholder="Defects found" value={v.defectsFound} onChange={(e) => setV({ ...v, defectsFound: e.target.value })} aria-label="Defects found" />
            <input className={inputCls + " md:col-span-2"} placeholder="Notes" value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} aria-label="Visit notes" /><input className={inputCls} placeholder="Action agreed" value={v.action} onChange={(e) => setV({ ...v, action: e.target.value })} aria-label="Action agreed" /><input className={inputCls} placeholder="Owner" value={v.owner} onChange={(e) => setV({ ...v, owner: e.target.value })} /></div>
          <div className="mt-2"><Btn disabled={!v.vendorId} onClick={saveVisit} data-testid="visit-save">Save the visit</Btn></div>
          <ul className="mt-3 text-sm">{(visits.data || []).slice(0, 6).map((x) => <li key={x.id}>{x.day}: {x.vendor} ({x.kind}){x.score ? ", " + x.score + "/5" : ""}. {x.notes} {x.action && <span className="text-gray-600">Action: {x.action}</span>}</li>)}</ul>
        </Card>
        <Card title="Inspect a roll of fabric (four-point system)">
          <div className="grid gap-2 md:grid-cols-2"><input className={inputCls} placeholder="Supplier" value={r.supplier} onChange={(e) => setR({ ...r, supplier: e.target.value })} aria-label="Roll supplier" list="rs-v" /><datalist id="rs-v">{vendors.map((x) => <option key={x.vendorId} value={x.name} />)}</datalist><input className={inputCls} placeholder="Roll number" value={r.rollId} onChange={(e) => setR({ ...r, rollId: e.target.value })} aria-label="Roll number" />
            <input className={inputCls} type="number" placeholder="Penalty points" value={r.points} onChange={(e) => setR({ ...r, points: e.target.value })} aria-label="Penalty points" /><input className={inputCls} type="number" placeholder="Length (m)" value={r.lengthM} onChange={(e) => setR({ ...r, lengthM: e.target.value })} aria-label="Length" /><input className={inputCls} type="number" placeholder="Width (cm)" value={r.widthCm} onChange={(e) => setR({ ...r, widthCm: e.target.value })} aria-label="Width" />
            <div className="flex items-center gap-3 text-sm"><label><input type="checkbox" checked={r.widthOk} onChange={(e) => setR({ ...r, widthOk: e.target.checked })} /> Width ok</label><label><input type="checkbox" checked={r.shadeOk} onChange={(e) => setR({ ...r, shadeOk: e.target.checked })} /> Shade ok</label><label><input type="checkbox" checked={r.certificate} onChange={(e) => setR({ ...r, certificate: e.target.checked })} /> Certificate</label></div></div>
          <div className="mt-2"><Btn disabled={!r.supplier || !r.points || !r.lengthM} onClick={saveRoll} data-testid="roll-save">Save the roll</Btn></div>
          <ul className="mt-3 text-sm">{(rolls.data || []).slice(0, 6).map((x) => <li key={x.id}>{x.vendor}, roll {x.rollId || "-"}: {x.pointsPer100SqYd} points per 100 sq yd</li>)}</ul>
        </Card>
      </div>
    </div>
  );
}
