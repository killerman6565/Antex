import { useState } from "react";
import { purchasingApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad, fmtMoney } from "@/components/erp";

// Vendors (add one, see how many orders each has) and the scorecard (on time, quantity accuracy, lead times).
export default function Vendors({ tab }: { tab: "vendors" | "scorecard" }) {
  const vendors = useLoad(() => purchasingApi<any[]>("/vendors"));
  const score = useLoad(() => purchasingApi<any[]>("/scorecard"));
  const [f, setF] = useState({ name: "", kind: "fabric", country: "South Africa", leadDaysDefault: "" });
  const [err, setErr] = useState("");
  const add = async () => {
    setErr("");
    try { await purchasingApi("/vendors", send("POST", { ...f, leadDaysDefault: f.leadDaysDefault === "" ? null : Number(f.leadDaysDefault) })); setF({ ...f, name: "" }); vendors.reload(); score.reload(); } catch (e: any) { setErr(e.message); }
  };
  if (tab === "scorecard") {
    return (
      <div className="p-4 md:p-6">
        <PageHead title="Vendor scorecard" sub="On time means the last receipt came in on or before the due date. Quantity accuracy is received over ordered on finished orders. Quality comes from the receiving checks, fabric inspection points and visits (Quality, Supplier quality). The overall score is 40% on time, 40% quality, 20% quantity." />
        <Notice>{score.err}</Notice>
        <Table head={["Vendor", "Kind", "Orders", "Open value", "On time", "Quantity accuracy", "Quality", "Overall score", "Promised days", "Actual days"]} empty="No vendor has an order yet.">
          {(score.data || []).map((s) => (
            <tr key={s.vendorId} className="border-t border-gray-100">
              <td className="p-2 font-medium">{s.name}</td><td className="p-2">{s.kind}</td><td className="p-2 tabular-nums">{s.pos}</td><td className="p-2 tabular-nums">{fmtMoney(s.openValue)}</td>
              <td className="p-2 tabular-nums">{s.onTimePct === null ? "n/a" : s.onTimePct + "%"}</td><td className="p-2 tabular-nums">{s.quantityAccuracyPct === null ? "n/a" : s.quantityAccuracyPct + "%"}</td><td className="p-2 tabular-nums">{s.quality && s.quality.qualityScore !== null ? s.quality.qualityScore : "n/a"}</td><td className="p-2 font-semibold tabular-nums" data-testid="vendor-score">{s.score === null || s.score === undefined ? "n/a" : s.score}</td>
              <td className="p-2 tabular-nums">{s.promisedDays ?? "n/a"}</td><td className="p-2 tabular-nums">{s.actualDays ?? "n/a"}</td>
            </tr>
          ))}
        </Table>
      </div>
    );
  }
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Vendors" sub="Who we buy from." />
      <Notice>{err || vendors.err}</Notice>
      <Card title="Add a vendor" className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Field label="Name" className="col-span-2"><input aria-label="Vendor name" className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Kind"><select aria-label="Vendor kind" className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{["fabric", "trim", "CMT", "outwork", "service"].map((k) => <option key={k}>{k}</option>)}</select></Field>
          <Field label="Country"><input className={inputCls} value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })} /></Field>
          <Field label="Usual lead days"><input type="number" min={0} className={inputCls} value={f.leadDaysDefault} onChange={(e) => setF({ ...f, leadDaysDefault: e.target.value })} /></Field>
        </div>
        <div className="mt-3"><Btn onClick={add} disabled={!f.name.trim()}>Add vendor</Btn></div>
      </Card>
      <Table head={["Code", "Name", "Kind", "Country", "Usual lead days", "Orders", "Open orders"]} empty="No vendors yet.">
        {(vendors.data || []).map((v) => (
          <tr key={v.id} className="border-t border-gray-100"><td className="p-2">{v.code}</td><td className="p-2 font-medium">{v.name}</td><td className="p-2">{v.kind}</td><td className="p-2">{v.country}</td><td className="p-2 tabular-nums">{v.leadDaysDefault ?? ""}</td><td className="p-2 tabular-nums">{v.pos}</td><td className="p-2 tabular-nums">{v.openPos}</td></tr>
        ))}
      </Table>
    </div>
  );
}
