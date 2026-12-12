import { useState } from "react";
import { Link } from "wouter";
import { omApi, plmApi, salesApi, rootApi, trimsApi, qualityApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad } from "@/components/erp";
import { PAPER } from "@/lib/paperRegister";
import { api } from "@/modules/robot/lib/api";
import { cfgForDay, todayStr, type Config } from "@/modules/robot/lib/calc";
import { lostReasonsOf } from "@/modules/robot/lib/losses";
import * as F from "@/lib/floorForms";

// Every sheet the factory prints, and where each one is captured back. The sheets that were missing are printed from here: blank, or made from a record (a day's roll call, a line's
// shift, a job's critical path, a style's sample request). The rest print from the page named beside them.
export default function PaperRegister() {
  const cfg = useLoad(() => api<Config>("/config"));
  const jobs = useLoad(() => omApi<any[]>("/orders?scope=recent"));
  const styles = useLoad(() => plmApi<any[]>("/styles"));
  const sos = useLoad(() => salesApi<any[]>("/sales-orders"));
  const reqs = useLoad(() => trimsApi<any[]>("/requisitions"));
  const ncs = useLoad(() => rootApi<any[]>("/om/quality/actions"));
  const [date, setDate] = useState(todayStr()); const [lineId, setLineId] = useState(""); const [jobId, setJobId] = useState(""); const [styleId, setStyleId] = useState(""); const [soId, setSoId] = useState(""); const [reqId, setReqId] = useState(""); const [ncId, setNcId] = useState("");
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const lines = (cfg.data && cfg.data.lines) || [];
  const lineName = (lines.find((l) => l.id === lineId) || { name: "" }).name;
  const done = (name: string, printed: boolean) => { setErr(printed ? "" : "The print window was blocked. Allow pop-ups for this site."); setOk(printed ? name + " opened for printing." : ""); };
  const guard = async (name: string, fn: () => Promise<boolean> | boolean) => { setErr(""); setOk(""); try { done(name, await fn()); } catch (e: any) { setErr(e.message); } };
  const reasons = cfg.data ? lostReasonsOf(cfg.data).map((r) => r.reason) : [];

  const pr: Record<string, { blank: () => boolean; record?: () => Promise<boolean> }> = {
    rollcall: { blank: () => F.printRollCallSheet({ date }), record: async () => { const a = await api<any>("/ext/attendance?date=" + date); const by = new Map<string, { name: string; operators: { name: string }[] }>(); for (const o of a.operators) { const ln: string = (a.lines.find((l: any) => l.id === o.homeLineId) || { name: "No line" }).name; const g: { name: string; operators: { name: string }[] } = by.get(ln) || { name: ln, operators: [] }; g.operators.push({ name: o.name }); by.set(ln, g); } return F.printRollCallSheet({ date, lines: Array.from(by.values()), reasons: (a.reasons || []).map((r: any) => (typeof r === "string" ? r : r.name || r.reason || "")).filter(Boolean) }); } },
    endofshift: { blank: () => F.printEndOfShiftSheet({ date }), record: async () => { const d = await qualityApi<any>("/defect-names").catch(() => ({ names: [] })); return F.printEndOfShiftSheet({ date, line: lineName, slots: cfg.data ? cfgForDay(cfg.data, date).slots.map((s) => ({ label: s.label, minutes: s.minutes })) : undefined, lostReasons: reasons, defectNames: d.names }); } },
    downtime: { blank: () => F.printDowntimeLog({ date }), record: async () => F.printDowntimeLog({ date, line: lineName, reasons }) },
    linechange: { blank: () => F.printLineChangeSheet({ date }), record: async () => { const j = (jobs.data || []).find((x) => String(x.id) === jobId); return F.printLineChangeSheet({ date, line: lineName, toJob: j ? j.orderNo : "" }); } },
    criticalpath: { blank: () => F.printCriticalPathSheet({}), record: async () => { const j = (jobs.data || []).find((x) => String(x.id) === jobId); if (!j) throw new Error("Choose a job."); const r = await omApi<any>("/job-steps/" + j.id); return F.printCriticalPathSheet({ job: { orderNo: j.orderNo, customer: j.client, style: j.styleName, delivery: j.deliveryDate }, steps: r.steps }); } },
    samplerequest: { blank: () => F.printSampleRequest({}), record: async () => { const s = (styles.data || []).find((x) => x.id === styleId); if (!s) throw new Error("Choose a style."); return F.printSampleRequest({ style: s.styleNo, customer: s.customer && s.customer.name, colour: "", sampleType: "Fit sample" }); } },
    sealcard: { blank: () => F.printSealCard({}), record: async () => { const s = (styles.data || []).find((x) => x.id === styleId); if (!s) throw new Error("Choose a style."); return F.printSealCard({ style: s.styleNo, customer: s.customer && s.customer.name, season: s.seasonName }); } },
    putaway: { blank: () => F.printPutAwaySlip({}) },
    pick: { blank: () => F.printMaterialPickList({}), record: async () => { const r = (reqs.data || []).find((x) => String(x.id) === reqId); if (!r) throw new Error("Choose a requisition."); const d = await trimsApi<any>("/requisitions/" + r.id); return F.printMaterialPickList({ reqNo: d.reqNo, job: d.orderNo, lines: (d.lines || []).map((l: any) => ({ item: l.itemName, code: l.itemCode, qty: l.qtyRequired, uom: l.uom })) }); } },
    ncform: { blank: () => F.printNcForm({}), record: async () => { const n = (ncs.data || []).find((x) => String(x.id) === ncId); if (!n) throw new Error("Choose a non-conformance."); return F.printNcForm({ ncNo: String(n.id), orderNo: n.orderNo, client: n.client, problem: n.problem, stage: n.stage, qty: n.qtyAffected, owner: n.owner, due: n.due, rootCause: n.rootCause, solution: n.solution }); } },
    proforma: { blank: () => F.printProForma({}), record: async () => { const o = (sos.data || []).find((x) => String(x.id) === soId); if (!o) throw new Error("Choose a sales order."); return F.printProForma(await salesApi<any>("/sales-orders/" + o.id)); } },
  };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Paper register" sub="Every sheet the factory prints, and where it is captured back." />
      <Notice>{err}</Notice><Notice kind="ok">{ok}</Notice>
      <Card title="Make a sheet from a record" className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Date"><input aria-label="Sheet date" type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Line"><select aria-label="Sheet line" className={inputCls} value={lineId} onChange={(e) => setLineId(e.target.value)}><option value="">Choose</option>{lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="Job"><select aria-label="Sheet job" className={inputCls} value={jobId} onChange={(e) => setJobId(e.target.value)}><option value="">Choose</option>{(jobs.data || []).map((o) => <option key={o.id} value={o.id}>{o.orderNo} · {o.styleName}</option>)}</select></Field>
          <Field label="Style"><select aria-label="Sheet style" className={inputCls} value={styleId} onChange={(e) => setStyleId(e.target.value)}><option value="">Choose</option>{(styles.data || []).map((s) => <option key={s.id} value={s.id}>{s.styleNo}</option>)}</select></Field>
          <Field label="Sales order"><select aria-label="Sheet sales order" className={inputCls} value={soId} onChange={(e) => setSoId(e.target.value)}><option value="">Choose</option>{(sos.data || []).map((o) => <option key={o.id} value={o.id}>{o.soNo}</option>)}</select></Field>
          <Field label="Requisition"><select aria-label="Sheet requisition" className={inputCls} value={reqId} onChange={(e) => setReqId(e.target.value)}><option value="">Choose</option>{(reqs.data || []).map((r) => <option key={r.id} value={r.id}>{r.reqNo}</option>)}</select></Field>
          <Field label="Non-conformance"><select aria-label="Sheet NC" className={inputCls} value={ncId} onChange={(e) => setNcId(e.target.value)}><option value="">Choose</option>{(ncs.data || []).map((n) => <option key={n.id} value={n.id}>{String(n.problem).slice(0, 40)}</option>)}</select></Field>
        </div>
      </Card>
      <Table head={["Sheet", "Module", "Printed from", "Captured back on", "Print"]}>
        {PAPER.map((p) => (
          <tr key={p.key} className="border-t border-gray-100" data-testid="paper-row" data-key={p.key}>
            <td className="p-2 font-medium">{p.name}</td><td className="p-2 text-xs">{p.module}</td><td className="p-2 text-xs">{p.printsFrom}</td>
            <td className="p-2 text-xs"><Link href={"~" + p.capture.href} className="text-primary underline" data-testid={"capture-" + p.key}>{p.capture.label}</Link></td>
            <td className="p-2 whitespace-nowrap">{p.blank && pr[p.key] && <><Btn kind="plain" onClick={() => guard(p.name, pr[p.key].blank)} data-testid={"blank-" + p.key}>Blank</Btn>{pr[p.key].record && <Btn kind="plain" className="ml-1" onClick={() => guard(p.name, pr[p.key].record as () => Promise<boolean>)} data-testid={"record-" + p.key}>From the record</Btn>}</>}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
