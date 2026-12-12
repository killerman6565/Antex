import { useState } from "react";
import { fgApi, rootApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Btn, Card, Field, inputCls, useLoad } from "@/components/erp";

// Count a SKU in a bin (the difference is posted with a reason), and move stock between bins or from firsts down to seconds.
export default function Adjust() {
  const skus = useLoad(() => fgApi<any[]>("/skus"));
  const reasons = useLoad(() => rootApi<any>("/reasons?kind=adjustment"));
  const [a, setA] = useState({ skuId: "", grade: "first", location: "", counted: "", reasonId: "", note: "" });
  const [t, setT] = useState({ skuId: "", fromGrade: "first", toGrade: "first", fromLocation: "", toLocation: "", qty: "" });
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const adjust = async () => { setErr(""); setOk(""); try { const r = await fgApi<any>("/adjust", send("POST", { ...a, counted: Number(a.counted) })); setOk(r.adjNo + ": system had " + r.system + ", counted " + r.counted + " (" + (r.difference > 0 ? "+" : "") + r.difference + ")."); setA({ ...a, counted: "", note: "" }); } catch (e: any) { setErr(e.message); } };
  const transfer = async () => { setErr(""); setOk(""); try { const r = await fgApi<any>("/transfer", send("POST", { ...t, qty: Number(t.qty) })); setOk(r.trfNo + " moved."); setT({ ...t, qty: "" }); } catch (e: any) { setErr(e.message); } };
  const opts = (skus.data || []).map((s) => <option key={s.id} value={s.id}>{s.skuCode}</option>);
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Count and move" sub="Fix the stock to what is on the shelf, or move it to another bin or grade." />
      <Notice>{err || skus.err}</Notice><Notice kind="ok">{ok}</Notice>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Stock count">
          <div className="grid grid-cols-2 gap-3">
            <Field label="SKU" className="col-span-2"><select aria-label="Count SKU" className={inputCls} value={a.skuId} onChange={(e) => setA({ ...a, skuId: e.target.value })}><option value="">Choose</option>{opts}</select></Field>
            <Field label="Grade"><select aria-label="Count grade" className={inputCls} value={a.grade} onChange={(e) => setA({ ...a, grade: e.target.value })}><option value="first">First</option><option value="second">Second</option></select></Field>
            <Field label="Bin"><input aria-label="Count bin" className={inputCls} value={a.location} onChange={(e) => setA({ ...a, location: e.target.value })} /></Field>
            <Field label="Counted"><input aria-label="Counted" type="number" min={0} className={inputCls} value={a.counted} onChange={(e) => setA({ ...a, counted: e.target.value })} /></Field>
            <Field label="Reason"><select aria-label="Count reason" className={inputCls} value={a.reasonId} onChange={(e) => setA({ ...a, reasonId: e.target.value })}><option value="">Choose</option>{(reasons.data ? reasons.data.reasons : []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
            <Field label="Note" className="col-span-2"><input aria-label="Count note" className={inputCls} value={a.note} onChange={(e) => setA({ ...a, note: e.target.value })} /></Field>
          </div>
          <div className="mt-3"><Btn onClick={adjust} disabled={!a.skuId || a.counted === "" || !a.reasonId}>Post the count</Btn></div>
        </Card>
        <Card title="Move stock">
          <div className="grid grid-cols-2 gap-3">
            <Field label="SKU" className="col-span-2"><select aria-label="Move SKU" className={inputCls} value={t.skuId} onChange={(e) => setT({ ...t, skuId: e.target.value })}><option value="">Choose</option>{opts}</select></Field>
            <Field label="From bin"><input aria-label="From bin" className={inputCls} value={t.fromLocation} onChange={(e) => setT({ ...t, fromLocation: e.target.value })} /></Field>
            <Field label="To bin"><input aria-label="To bin" className={inputCls} value={t.toLocation} onChange={(e) => setT({ ...t, toLocation: e.target.value })} /></Field>
            <Field label="From grade"><select aria-label="From grade" className={inputCls} value={t.fromGrade} onChange={(e) => setT({ ...t, fromGrade: e.target.value })}><option value="first">First</option><option value="second">Second</option></select></Field>
            <Field label="To grade"><select aria-label="To grade" className={inputCls} value={t.toGrade} onChange={(e) => setT({ ...t, toGrade: e.target.value })}><option value="first">First</option><option value="second">Second</option></select></Field>
            <Field label="Quantity"><input aria-label="Move quantity" type="number" min={1} className={inputCls} value={t.qty} onChange={(e) => setT({ ...t, qty: e.target.value })} /></Field>
          </div>
          <div className="mt-3"><Btn onClick={transfer} disabled={!t.skuId || !t.qty}>Move it</Btn></div>
        </Card>
      </div>
    </div>
  );
}
