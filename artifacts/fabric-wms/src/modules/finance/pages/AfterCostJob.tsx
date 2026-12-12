import { useState } from "react";
import { Link } from "wouter";
import { financeApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad, fmtMoney } from "@/components/erp";

// One job: each bucket costed against actual with the cause, the price it was invoiced at, the margin, and snapshots frozen at a point in time.
export default function AfterCostJob({ id }: { id: string }) {
  const a = useLoad(() => financeApi<any>("/aftercost/jobs/" + id), [id]);
  const snaps = useLoad(() => financeApi<any[]>("/aftercost/jobs/" + id + "/snapshots"), [id]);
  const props = useLoad(() => fetch("/api/costing/proposals").then((r) => r.json()));
  const [note, setNote] = useState(""); const [err, setErr] = useState(""); const [ok, setOk] = useState(""); const [pid, setPid] = useState("");
  const run = async (fn: () => Promise<any>, msg: string) => { setErr(""); setOk(""); try { await fn(); setOk(msg); a.reload(); snaps.reload(); } catch (e: any) { setErr(e.message); } };
  const j = a.data;
  if (!j) return <div className="p-6 text-sm">{a.err || "Loading..."}</div>;
  const col = (v: number | null) => (v === null ? <span className="text-gray-400">no actual</span> : <span className={v < 0 ? "text-red-700" : "text-green-700"}>{fmtMoney(v)}</span>);
  return (
    <div className="p-4 md:p-6">
      <PageHead title={j.orderNo + " · " + j.customer} sub={j.style + " · " + j.units + " units · costed from " + (j.costedFrom || "nothing (no proposal or bill of materials)") + " · minute rate " + fmtMoney(j.minuteRate)}><Link href="/aftercost" className="text-sm text-primary underline">All jobs</Link></PageHead>
      <Notice>{err || a.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Table head={["Bucket", "Costed", "Actual", "Variance", "%", "Cause"]}>
        {j.buckets.map((b: any) => <tr key={b.bucket} className="border-t border-gray-100" data-testid="ac-line"><td className="p-2 font-medium">{b.label}</td><td className="p-2 tabular-nums">{fmtMoney(b.costed)}</td><td className="p-2 tabular-nums">{b.actual === null ? "" : fmtMoney(b.actual)}</td><td className="p-2 tabular-nums">{col(b.variance)}</td><td className="p-2 tabular-nums text-xs">{b.variancePct === null ? "" : b.variancePct + "%"}</td><td className="p-2 text-xs">{b.cause}</td></tr>)}
        <tr className="border-t-2 border-gray-300 bg-gray-50 font-semibold" data-testid="ac-total"><td className="p-2">Total (where there is an actual)</td><td className="p-2 tabular-nums">{fmtMoney(j.costedCaptured)}</td><td className="p-2 tabular-nums">{fmtMoney(j.actualTotal)}</td><td className="p-2 tabular-nums">{col(j.variance)}</td><td></td><td className="p-2 text-xs font-normal">{j.complete ? "Every bucket has an actual." : "Some buckets have no actual yet."}</td></tr>
      </Table>
      {j.compare && <Card title="Costed against actual: units cut and units shipped" className="mt-4"><div data-testid="ac-compare">
        <table className="w-full text-sm"><thead><tr className="text-left text-xs text-gray-500"><th className="p-1">Basis</th><th className="p-1">Units</th><th className="p-1">Costed</th><th className="p-1">Actual</th><th className="p-1">Variance</th><th className="p-1">Actual per unit</th></tr></thead><tbody>
          {(["cut", "shipped"] as const).filter((k) => j.compare.basis === "both" || j.compare.basis === k).map((k) => <tr key={k} className="border-t border-gray-100" data-testid={"ac-basis-" + k}><td className="p-1 font-medium">{k === "cut" ? "On units cut" : "On units shipped"}</td><td className="p-1 tabular-nums">{j.compare[k].units}</td><td className="p-1 tabular-nums">{fmtMoney(j.compare[k].costedCaptured)}</td><td className="p-1 tabular-nums">{fmtMoney(j.compare[k].actual)}</td><td className="p-1 tabular-nums">{col(j.compare[k].variance)}</td><td className="p-1 tabular-nums">{j.compare[k].actualPerUnit === null ? "n/a" : fmtMoney(j.compare[k].actualPerUnit)}</td></tr>)}
        </tbody></table>
        <div className="mt-1 text-xs text-gray-500">Costed is the costing per unit ({fmtMoney(j.compare.costedPerUnit)}) times the units; the actual cost is the same in both rows. Cut shows what making the job cost. Shipped shows what the customer actually got: units cut but not shipped (seconds, rejects, stock) widen the gap. The main table above is on {j.basisUsed === "shipped" ? "units shipped" : "units cut"}. Change this in Settings, Business rules.</div></div></Card>}
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card title="Invoiced (ex VAT, less credits)"><div className="text-xl font-semibold tabular-nums" data-testid="ac-revenue">{fmtMoney(j.revenue)}</div></Card>
        <Card title="Margin on actual cost"><div className="text-xl font-semibold tabular-nums">{j.margin === null ? "n/a" : fmtMoney(j.margin) + " (" + j.marginPct + "%)"}</div></Card>
        <Card title="Costed price"><div className="text-xl font-semibold tabular-nums">{j.costedPrice === null ? "n/a" : fmtMoney(j.costedPrice)}</div></Card>
        <Card title="Margin allowance in the costing"><div className="text-xl font-semibold tabular-nums">{fmtMoney(j.allowance)}</div></Card>
      </div>
      <Card title="Priced from" className="mt-4"><div className="flex flex-wrap items-end gap-3">
        <Field label="Costing proposal" className="w-96"><select aria-label="Proposal" className={inputCls} value={pid || j.proposalId} onChange={(e) => setPid(e.target.value)}><option value="">None (use the style's bill of materials)</option>{(props.data || []).map((p: any) => <option key={p.id} value={p.id}>{p.customer} · {p.style} · {p.status}</option>)}</select></Field>
        <Btn kind="plain" onClick={() => run(() => financeApi("/aftercost/jobs/" + id + "/proposal", send("PUT", { proposalId: pid || j.proposalId })), "Linked.")}>Link</Btn>
        <Field label="Snapshot note" className="w-72"><input aria-label="Snapshot note" className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Btn onClick={() => run(() => financeApi("/aftercost/jobs/" + id + "/snapshot", send("POST", { note })), "Snapshot saved.")}>Freeze a snapshot</Btn></div></Card>
      <h2 className="mb-1 mt-5 text-sm font-semibold">Snapshots</h2>
      <Table head={["Taken", "By", "Note", "Actual", "Variance"]} empty="None yet.">{(snaps.data || []).map((s) => <tr key={s.id} className="border-t border-gray-100" data-testid="ac-snapshot"><td className="p-2 text-xs">{String(s.at).slice(0, 16).replace("T", " ")}</td><td className="p-2">{s.takenBy}</td><td className="p-2">{s.note}</td><td className="p-2 tabular-nums">{fmtMoney(s.data.actualTotal)}</td><td className="p-2 tabular-nums">{col(s.data.variance)}</td></tr>)}</Table>
    </div>
  );
}
