import { useState } from "react";
import { qualityApi, omApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad } from "@/components/erp";
import { printMeasurementSheet } from "@/lib/qualityForms";

// Measure a garment against the style's spec: pick the job and size, enter each point, and any point outside its tolerance is flagged as you type.
export default function Measurements() {
  const jobs = useLoad(() => omApi<any[]>("/orders?scope=recent"));
  const [orderId, setOrderId] = useState(""); const [size, setSize] = useState("");
  const spec = useLoad(() => (orderId ? qualityApi<any>("/measurements/spec?orderId=" + orderId + (size ? "&size=" + encodeURIComponent(size) : "")) : Promise.resolve(null)), [orderId, size]);
  const results = useLoad(() => qualityApi<any>("/measurements" + (orderId ? "?orderId=" + orderId : "")), [orderId]);
  const [vals, setVals] = useState<Record<number, string>>({}); const [err, setErr] = useState(""); const [done, setDone] = useState<any>(null);
  const s = spec.data;
  const flag = (p: any) => { const v = vals[p.id]; if (v === undefined || v === "" || p.target === null) return null; const n = Number(v); return n >= p.target - p.tolMinus - 0.0001 && n <= p.target + p.tolPlus + 0.0001; };
  const save = async () => {
    setErr(""); setDone(null);
    try { const r = await qualityApi<any>("/measurements", send("POST", { orderId: Number(orderId), size, readings: s.points.map((p: any) => ({ specPointId: p.id, value: vals[p.id] })) })); setDone(r); setVals({}); results.reload(); } catch (e: any) { setErr(e.message); }
  };
  const r = results.data;
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Measurements" sub="One garment at a time, against the style's specification."> {s && s.points.length > 0 && size && <Btn kind="plain" onClick={() => printMeasurementSheet(s, size)}>Print the sheet</Btn>}</PageHead>
      <Notice>{err || spec.err}</Notice>
      {done && <Notice kind={done.outOfTolerance ? "error" : "ok"}>{done.points + " points saved: " + (done.outOfTolerance ? done.outOfTolerance + " out of tolerance." : "all within tolerance.")}</Notice>}
      <Card className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Job" className="md:col-span-2"><select aria-label="Job" className={inputCls} value={orderId} onChange={(e) => { setOrderId(e.target.value); setSize(""); setVals({}); }}><option value="">Choose</option>{(jobs.data || []).filter((o: any) => o.status !== "Dispatched" && o.status !== "Cancelled").map((o: any) => <option key={o.id} value={o.id}>{o.orderNo} · {o.client} · {o.styleName}</option>)}</select></Field>
          <Field label="Size"><select aria-label="Size" className={inputCls} value={size} onChange={(e) => { setSize(e.target.value); setVals({}); }}><option value="">Choose</option>{(s ? s.sizes : []).map((z: string) => <option key={z}>{z}</option>)}</select></Field>
        </div>
        {s && s.sizes.length === 0 && <p className="mt-2 text-sm text-gray-600">This job's style has no specification yet. Add points in Styles, Measurements.</p>}
        {s && size && (
          <div className="mt-3" data-testid="spec-table">
            <Table head={["Point", "Target", "Allowed range", "Measured", ""]}>
              {s.points.filter((p: any) => p.target !== null).map((p: any) => {
                const f = flag(p);
                return <tr key={p.id} className="border-t border-gray-100"><td className="p-2">{p.name}</td><td className="p-2 tabular-nums">{p.target}</td><td className="p-2 tabular-nums text-xs">{(p.target - p.tolMinus).toFixed(1)} to {(p.target + p.tolPlus).toFixed(1)}</td>
                  <td className="p-1"><input aria-label={"Measure " + p.name} type="number" step="0.1" className={inputCls + " !w-28 " + (f === false ? "!border-red-500 bg-red-50" : "")} value={vals[p.id] ?? ""} onChange={(e) => setVals({ ...vals, [p.id]: e.target.value })} /></td>
                  <td className={"p-2 text-xs " + (f === false ? "font-semibold text-red-700" : "text-green-700")}>{f === null ? "" : f ? "within" : "OUT of tolerance"}</td></tr>;
              })}
            </Table>
            <div className="mt-2"><Btn onClick={save} disabled={!Object.values(vals).some((v) => v !== "")}>Save this garment</Btn></div>
          </div>
        )}
      </Card>
      {r && r.points > 0 && (
        <div className="grid gap-4 md:grid-cols-2" data-testid="measure-results">
          <div><div className="mb-1 text-sm font-semibold">Points out of tolerance: {r.outOfTolerance} of {r.points} ({r.outPct}%)</div>
            <Table head={["Point", "Measured", "Out", "Out %"]}>{r.byPoint.map((p: any) => <tr key={p.name} className="border-t border-gray-100"><td className="p-2">{p.name}</td><td className="p-2 tabular-nums">{p.measured}</td><td className="p-2 tabular-nums">{p.out}</td><td className={"p-2 tabular-nums " + (p.outPct > 0 ? "font-semibold text-red-700" : "")}>{p.outPct}%</td></tr>)}</Table></div>
          <div><div className="mb-1 text-sm font-semibold">Garments measured: {r.samples.length}</div>
            <Table head={["Job", "Size", "Points", "Out", "By"]}>{r.samples.slice(0, 12).map((x: any) => <tr key={x.sampleRef} className="border-t border-gray-100"><td className="p-2">{x.orderNo}</td><td className="p-2">{x.size}</td><td className="p-2 tabular-nums">{x.points}</td><td className={"p-2 tabular-nums " + (x.out ? "font-semibold text-red-700" : "")}>{x.out}</td><td className="p-2">{x.by}</td></tr>)}</Table></div>
        </div>
      )}
    </div>
  );
}
