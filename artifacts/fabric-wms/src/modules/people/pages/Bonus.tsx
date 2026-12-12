import { Link } from "wouter";
import { PageHead, Table, Notice, Card, useLoad, fmtDate, fmtMoney } from "@/components/erp";
import { rootApi } from "@/lib/erpApi";
import { useState } from "react";

// An optional calculator: what each line would earn for a week, from its efficiency on standard minutes. It calculates only. Nothing is paid or exported from here, and it is off until switched on in Settings.
export default function Bonus() {
  const [week, setWeek] = useState(new Date(Date.now() + 2 * 3600e3 - 7 * 864e5).toISOString().slice(0, 10));
  const d = useLoad<any>(() => rootApi("/workforce/bonus?week=" + week), [week]); const x = d.data;
  return (
    <div className="p-4 md:p-6" data-testid="bonus-page">
      <PageHead title="Team bonus" sub="A calculator by line and week, on efficiency against standard minutes. It does not pay or export anything.">
        <input type="date" className="rounded border border-gray-300 px-2 py-1.5 text-sm" value={week} onChange={(e) => setWeek(e.target.value)} aria-label="Any day in the week" />
      </PageHead>
      <Notice>{d.err}</Notice>
      {x && !x.enabled && <Card><p className="text-sm" data-testid="bonus-off">{x.message} <Link href="~/settings" className="text-primary underline">Open Settings</Link></p></Card>}
      {x && x.enabled && <>
        <p className="mb-3 text-sm text-gray-700">Week {fmtDate(x.week)} to {fmtDate(x.to)}. Starts above {x.rule.startsAbovePct}%, {fmtMoney(x.rule.randPerPoint)} per operator for each point above it{x.rule.capRand > 0 ? ", capped at " + fmtMoney(x.rule.capRand) : ""}. Total for the factory: <b>{fmtMoney(x.total)}</b>.</p>
        <Table head={["Line", "Days", "Efficiency on standard", "Points above start", "Operators", "Per operator", "Line total"]} empty="No production that week.">
          {x.rows.map((r: any) => <tr key={r.lineId} className="border-t border-gray-100" data-testid="bonus-row"><td className="p-2 font-medium">{r.line}</td><td className="p-2">{r.days}</td><td className="p-2">{r.efficiencyPct}%</td><td className="p-2">{r.pointsAbove}</td><td className="p-2">{r.operators}</td><td className="p-2">{fmtMoney(r.perOperator)}{r.capped ? " (cap)" : ""}</td><td className="p-2">{fmtMoney(r.total)}</td></tr>)}
        </Table>
        <p className="mt-3 text-xs text-gray-600">{x.note}</p></>}
    </div>
  );
}
