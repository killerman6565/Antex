import { useState } from "react";
import { PageHead, Table, Notice, Card, inputCls, useLoad } from "@/components/erp";
import { rootApi } from "@/lib/erpApi";

type R = { lineId: string; name: string; paid: number; producing: number; outside: number; absent: number; leave: number; training: number; unaccounted: number };
type NK = Exclude<keyof R, "lineId" | "name">;
const BUCKETS: [NK, string, string][] = [["producing", "Producing at standard", "bg-green-600"], ["outside", "Lost outside the line's control", "bg-amber-500"], ["unaccounted", "Unaccounted", "bg-gray-400"], ["training", "In training", "bg-blue-500"], ["leave", "On leave", "bg-blue-300"], ["absent", "Absent", "bg-red-500"]];
const hrs = (m: number) => Math.round(m / 60).toLocaleString("en-ZA") + " h";
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 + "%" : "");
// Every paid minute, put in exactly one bucket, so the gap between the hours people were paid for and the work earned is never a mystery.
export default function WhereMinutes() {
  const [days, setDays] = useState("28");
  const to = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10); const from = new Date(Date.now() + 2 * 3600e3 - (Number(days) - 1) * 864e5).toISOString().slice(0, 10);
  const d = useLoad<{ total: R; rows: R[]; note: string }>(() => rootApi("/workforce/minutes?from=" + from + "&to=" + to), [days]);
  const t = d.data ? d.data.total : null;
  return (
    <div className="p-4 md:p-6" data-testid="where-minutes">
      <PageHead title="Where the minutes went" sub="Every paid minute in one place: producing, lost outside the line's control, absent, on leave, in training, or unaccounted.">
        <select className={inputCls + " !w-40"} value={days} onChange={(e) => setDays(e.target.value)} aria-label="Period">{[["7", "Last 7 days"], ["28", "Last 28 days"], ["91", "Last 13 weeks"]].map((o) => <option key={o[0]} value={o[0]}>{o[1]}</option>)}</select>
      </PageHead>
      <Notice>{d.err}</Notice>
      {t && t.paid > 0 && <Card className="mb-4"><div className="mb-2 text-sm">{hrs(t.paid)} paid</div>
        <div className="flex h-6 w-full overflow-hidden rounded" role="img" aria-label="Paid minutes by bucket" data-testid="minutes-bar">{BUCKETS.map(([k, , c]) => <div key={k} className={c} style={{ width: (t[k] / t.paid) * 100 + "%" }} title={k + ": " + pct(t[k], t.paid)} />)}</div>
        <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2 lg:grid-cols-3">{BUCKETS.map(([k, label, c]) => <li key={k} className="flex items-center gap-2"><span className={"h-3 w-3 rounded " + c} />{label}: <b>{hrs(t[k])}</b> <span className="text-gray-500">{pct(t[k], t.paid)}</span></li>)}</ul></Card>}
      <Table head={["Line", "Paid", ...BUCKETS.map((b) => b[1])]} empty="No production days in this period.">
        {(d.data ? d.data.rows : []).filter((r) => r.paid > 0).map((r) => <tr key={r.lineId || "none"} className="border-t border-gray-100" data-testid="minutes-row"><td className="p-2 font-medium">{r.name}</td><td className="p-2">{hrs(r.paid)}</td>{BUCKETS.map(([k]) => <td key={k} className="p-2">{hrs(r[k])} <span className="text-xs text-gray-500">{pct(r[k], r.paid)}</span></td>)}</tr>)}
      </Table>
      {d.data && <p className="mt-3 text-xs text-gray-600">{d.data.note}</p>}
    </div>
  );
}
