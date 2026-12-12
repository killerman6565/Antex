import { useState } from "react";
import { rootApi } from "@/lib/erpApi";
import { PageHead, Notice, Field, inputCls, Table, useLoad } from "@/components/erp";

// Minutes of work each operator carries, from the line balance (the stations the balance gave them), averaged over the days that were balanced,
// against the length of a normal shift. A person well under a full shift is idle for part of the day; well over, is carrying too much.
type LoadRow = { garment: string; operatorId: string; name: string; days: number; avgLoadMin: number; operations: string[] };
const iso = (n: number) => new Date(Date.now() + 2 * 3600 * 1000 + n * 86400000).toISOString().slice(0, 10);

export default function OperatorMinutes() {
  const [days, setDays] = useState(30);
  const shift = useLoad(() => rootApi("/robot/shift"));
  const loads = useLoad(() => rootApi<{ rows: LoadRow[] }>("/robot/ext/operator-loads?from=" + iso(-days) + "&to=" + iso(0)), [days]);
  const std = shift.data ? shift.data.shift.patterns.find((p: any) => p.id === shift.data.shift.week.mon) : null;
  const shiftMinutes = std ? std.slots.reduce((a: number, s: any) => a + s.minutes, 0) : 0;
  const rows = (loads.data?.rows || []).slice().sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Operator minutes" sub="The minutes of work the line balance gave each operator on a normal day, against the length of the shift.">
        <Field label="Look back"><select className={inputCls} value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={14}>14 days</option><option value={30}>30 days</option><option value={60}>60 days</option><option value={90}>90 days</option></select></Field>
      </PageHead>
      <Notice>{loads.err}</Notice>
      <Table head={["Operator", "Garment", "Days balanced", "Minutes per day", "Of the shift", "Stations"]} empty={loads.data ? "No balanced days in this period. Balance a line in the morning plan." : "Loading"}>
        {rows.map((r) => {
          const share = shiftMinutes > 0 ? (r.avgLoadMin / shiftMinutes) * 100 : null;
          return (
            <tr key={r.garment + r.operatorId} className="border-t border-gray-100">
              <td className="p-2 font-medium">{r.name}</td><td className="p-2">{r.garment}</td><td className="p-2">{r.days}</td>
              <td className="p-2 tabular-nums">{Math.round(r.avgLoadMin)}</td>
              <td className={"p-2 tabular-nums " + (share !== null && share < 70 ? "text-amber-700" : share !== null && share > 105 ? "text-red-700" : "")}>{share === null ? "" : Math.round(share) + "%"}</td>
              <td className="p-2 text-xs text-gray-600">{r.operations.join(", ")}</td>
            </tr>
          );
        })}
      </Table>
      <p className="mt-2 text-xs text-gray-500">A normal shift is {shiftMinutes} minutes (from the shift calendar, Monday). Earned minutes per operator from the floor arrive with scanning, when each bundle carries who sewed it.</p>
    </div>
  );
}
