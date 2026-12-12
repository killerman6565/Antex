import { useState } from "react";
import { qualityApi, rootApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad, fmtDate } from "@/components/erp";

// Defects found on a bundle, by reason, with what happened to them. The bundle must be in a run (Production robot, Bundles); the reasons logged cannot be more
// than the bundle holds (or, once scanned off the line, its rejects).
export default function BundleDefects() {
  const list = useLoad(() => qualityApi<any[]>("/bundle-rejects"));
  const names = useLoad(() => qualityApi<any>("/defect-names"));
  const runs = useLoad(() => rootApi<any>("/robot/bundles"));
  const [f, setF] = useState({ runId: "", bundleNo: "", qty: "1", reason: "", severity: "Minor", stage: "examining", disposition: "pending", operator: "", reworkMinutes: "", note: "" });
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const save = async () => {
    setErr(""); setOk("");
    try { await qualityApi("/bundle-rejects", send("POST", { ...f, runId: Number(f.runId), bundleNo: Number(f.bundleNo), qty: Number(f.qty), reworkMinutes: f.reworkMinutes === "" ? 0 : Number(f.reworkMinutes) })); setOk("Defect logged."); setF({ ...f, bundleNo: "", qty: "1", note: "" }); list.reload(); } catch (e: any) { setErr(e.message); }
  };
  const dispose = async (id: number, d: string) => { setErr(""); try { await qualityApi("/bundle-rejects/" + id + "/disposition", send("PUT", { disposition: d, reworkMinutes: d === "repaired" ? 6 : 0 })); list.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Defects on bundles" sub="What was wrong, on which bundle, and whether it was repaired or scrapped." />
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Card title="Log a defect" className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Bundle run"><select aria-label="Run" className={inputCls} value={f.runId} onChange={(e) => setF({ ...f, runId: e.target.value })}><option value="">Choose</option>{(runs.data ? runs.data.runs : []).map((r: any) => <option key={r.id} value={r.id}>Run {r.id} · {r.cutSheet || r.orderNo} · {r.colour}</option>)}</select></Field>
          <Field label="Bundle number"><input aria-label="Bundle number" type="number" min={1} className={inputCls} value={f.bundleNo} onChange={(e) => setF({ ...f, bundleNo: e.target.value })} /></Field>
          <Field label="Garments"><input aria-label="Garments" type="number" min={1} className={inputCls} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
          <Field label="Defect"><select aria-label="Defect" className={inputCls} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}><option value="">Choose</option>{(names.data ? names.data.names : []).map((n: string) => <option key={n}>{n}</option>)}</select></Field>
          <Field label="Severity"><select aria-label="Severity" className={inputCls} value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}>{["Minor", "Major", "Critical"].map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Found at"><select aria-label="Stage" className={inputCls} value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}>{["line", "examining", "final"].map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="What happened"><select aria-label="Disposition" className={inputCls} value={f.disposition} onChange={(e) => setF({ ...f, disposition: e.target.value })}>{["pending", "repaired", "scrapped"].map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Operator (who sewed it)"><input aria-label="Operator" className={inputCls} value={f.operator} onChange={(e) => setF({ ...f, operator: e.target.value })} /></Field>
          <Field label="Rework minutes (each)"><input type="number" min={0} className={inputCls} value={f.reworkMinutes} onChange={(e) => setF({ ...f, reworkMinutes: e.target.value })} /></Field>
          <Field label="Note" className="md:col-span-3"><input aria-label="Note" className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>
        <div className="mt-3"><Btn onClick={save} disabled={!f.runId || !f.bundleNo || !f.reason}>Log defect</Btn></div>
      </Card>
      <Table head={["When", "Run", "Bundle", "Job", "Style", "Size", "Garments", "Defect", "Severity", "Found at", "Operator", "What happened", ""]} empty="No defects logged.">
        {(list.data || []).map((r) => (
          <tr key={r.id} className="border-t border-gray-100" data-testid="defect-row">
            <td className="p-2 tabular-nums text-xs">{fmtDate(String(r.at).slice(0, 10))}</td><td className="p-2">{r.runId}</td><td className="p-2">{String(r.bundleNo).padStart(3, "0")}</td><td className="p-2">{r.orderNo}</td><td className="p-2">{r.style}</td><td className="p-2">{r.size}</td><td className="p-2 tabular-nums">{r.qty}</td>
            <td className="p-2">{r.reason}</td><td className={"p-2 " + (r.severity !== "Minor" ? "font-semibold text-red-700" : "")}>{r.severity}</td><td className="p-2">{r.stage}</td><td className="p-2">{r.operator}</td><td className="p-2">{r.disposition}</td>
            <td className="p-2 whitespace-nowrap text-xs">{r.disposition === "pending" && <><button className="mr-2 text-primary underline" onClick={() => dispose(r.id, "repaired")}>Repaired</button><button className="text-primary underline" onClick={() => dispose(r.id, "scrapped")}>Scrapped</button></>}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
