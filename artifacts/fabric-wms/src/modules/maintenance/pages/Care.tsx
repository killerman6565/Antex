import { StartA3 } from "@/components/StartA3";
import { useState } from "react";
import { Link } from "wouter";
import { maintenanceApi, send } from "@/lib/erpApi";
import { PageHead, Card, Table, Btn, Notice, inputCls, useLoad } from "@/components/erp";

// Asset care at a glance: how much of the maintenance work is planned against breakdown, how long things take, which faults hurt most, who and what repeats, the spares, and the budget.
const Stat = ({ label, value, sub }: { label: string; value: string; sub?: string }) => <div className="rounded border border-gray-200 bg-white p-3"><div className="text-xs text-gray-500">{label}</div><div className="text-2xl font-semibold tabular-nums">{value}</div>{sub && <div className="text-xs text-gray-500">{sub}</div>}</div>;

export default function Care() {
  const k = useLoad<any>(() => maintenanceApi("/kpis?days=90"), []);
  const fm = useLoad<any>(() => maintenanceApi("/failure-modes/ranked?days=180"), []);
  const rp = useLoad<any>(() => maintenanceApi("/repeat?days=90"), []);
  const sp = useLoad<any[]>(() => maintenanceApi("/spares"), []);
  const bu = useLoad<any>(() => maintenanceApi("/budget"), []);
  const [amount, setAmount] = useState(""); const [rate, setRate] = useState(""); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const kk = k.data, b = bu.data;
  const saveBudget = async () => { setErr(""); setMsg(""); try { await maintenanceApi("/budget", send("PUT", { month: b.month, amount: Number(amount || b.budget), labourRate: Number(rate || b.labourRate) })); setMsg("Saved"); bu.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6" data-testid="care">
      <PageHead title="Asset care" sub="Planned work against breakdowns, the faults that cost most, what repeats, the spares and the budget. Last 90 days unless stated." />
      <Notice>{k.err || err}</Notice>
      {kk && <div className="mb-4 grid gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Stat label="Breakdowns" value={String(kk.breakdowns)} sub={kk.breakdownHours + " hours down"} />
        <Stat label="Services done" value={String(kk.serviceJobsDone)} sub={kk.plannedToBreakdownRatio === null ? "" : kk.plannedToBreakdownRatio + " planned for each breakdown"} />
        <Stat label="Time to repair" value={kk.mttrMinutes + " min"} sub="average" />
        <Stat label="Time between failures" value={kk.mtbfHours === null ? "-" : kk.mtbfHours + " h"} sub="line running hours per breakdown" />
        <Stat label="Response" value={kk.responseMinutes === null ? "-" : kk.responseMinutes + " min"} sub={kk.responseSamples + " calls answered"} />
        <Stat label="Machines" value={String(kk.machines)} />
      </div>}
      <h3 className="mb-1 text-sm font-semibold">Faults that hurt most (ranked by risk)</h3>
      {fm.data && fm.data.unclassified > 0 && <p className="mb-1 text-xs text-amber-800">{fm.data.unclassified} closed breakdowns have no failure mode: they are not in this list.</p>}
      <Table head={["Machine type", "Fault", "Times", "Minutes down", "Severity", "Hard to see", "Risk", "Suggestion"]} empty="No breakdowns have a failure mode yet.">
        {(fm.data ? fm.data.rows : []).map((r: any) => <tr key={r.id} className="border-t border-gray-100" data-testid="ranked-row"><td className="p-2 text-xs">{r.machineTypeName}</td><td className="p-2">{r.symptom}<div className="text-xs text-gray-500">{r.cause}</div></td><td className="p-2 tabular-nums">{r.breakdowns}</td><td className="p-2 tabular-nums">{r.minutesDown}</td><td className="p-2">{r.severity}</td><td className="p-2">{r.detectability}</td><td className="p-2 font-semibold tabular-nums">{r.rpn}</td><td className="p-2 text-xs">{r.proposal} <StartA3 title={"Stop " + r.symptom + " on " + r.machineTypeName} source="repeat" sourceRef={"mode:" + r.id} current={r.breakdowns + " breakdowns, " + r.minutesDown + " minutes down in 180 days"} /></td></tr>)}
      </Table>
      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <Card title="Same machine, three or more breakdowns"><ul className="text-sm" data-testid="repeat-machines">{(rp.data ? rp.data.machines : []).map((m: any) => <li key={m.machineId}><Link href={"/machines/" + m.machineId} className="text-primary underline">{m.assetNo}</Link> ({m.typeName}): {m.breakdowns} times, {m.minutesDown} min <StartA3 title={"Stop repeat breakdowns of " + m.assetNo} source="repeat" sourceRef={"machine:" + m.machineId} current={m.breakdowns + " breakdowns in 90 days, " + m.minutesDown + " minutes down"} /></li>)}{rp.data && rp.data.machines.length === 0 && <li className="text-gray-500">None.</li>}</ul></Card>
        <Card title="Same operator, three or more"><ul className="text-sm">{(rp.data ? rp.data.operators : []).map((o: any, i: number) => <li key={i}>{o.operator}: {o.breakdowns} breakdowns on {o.machines} machines</li>)}{rp.data && rp.data.operators.length === 0 && <li className="text-gray-500">None.</li>}</ul></Card>
        <Card title="Same fault on the same machine"><ul className="text-sm">{(rp.data ? rp.data.sameFault : []).map((o: any, i: number) => <li key={i}>{o.assetNo}: {o.symptom}, {o.times} times</li>)}{rp.data && rp.data.sameFault.length === 0 && <li className="text-gray-500">None.</li>}</ul></Card>
      </div>
      <h3 className="mb-1 mt-5 text-sm font-semibold">Spares</h3>
      <Table head={["Spare", "In stock", "Minimum", "Maximum", "Critical"]} empty="No spares yet.">
        {(sp.data || []).map((s) => <tr key={s.id} className={"border-t border-gray-100 " + (s.below ? "bg-red-50" : "")} data-testid="spare-row"><td className="p-2">{s.name}<div className="text-xs text-gray-500">{s.code}</div></td><td className={"p-2 tabular-nums " + (s.below ? "font-semibold text-red-700" : "")}>{s.onHand}{s.below ? " (below minimum)" : ""}</td><td className="p-2 tabular-nums">{s.min}</td><td className="p-2 tabular-nums">{s.max}</td><td className="p-2">{s.critical ? "Critical" : ""}</td></tr>)}
      </Table>
      {b && <Card title={"Budget against actual, " + b.month} className="mt-5"><div className="grid gap-3 md:grid-cols-5" data-testid="budget"><Stat label="Budget" value={"R " + b.budget.toLocaleString("en-ZA")} /><Stat label="Parts" value={"R " + b.parts.toLocaleString("en-ZA")} /><Stat label="Mechanic time" value={"R " + b.labour.toLocaleString("en-ZA")} sub={"at R " + b.labourRate + " an hour"} /><Stat label="Actual" value={"R " + b.actual.toLocaleString("en-ZA")} sub={b.over ? "Over budget" : ""} /><div className="flex items-end gap-2"><input className={inputCls} placeholder="Budget" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Budget" /><input className={inputCls} placeholder="Rate" value={rate} onChange={(e) => setRate(e.target.value)} aria-label="Hourly rate" /><Btn onClick={saveBudget}>Save</Btn></div></div>{msg && <div className="mt-2 text-xs text-green-700">{msg}</div>}</Card>}
    </div>
  );
}
