import { useEffect, useState } from "react";
import { financeApi, send } from "@/lib/erpApi";
import { usePermissions } from "@/lib/permissions";

// Exchange rates to the base currency (rand). One current rate per currency; an invoice keeps the rate in force when it was issued.
type Rate = { currency: string; rate: number; asOf: string };
const inp = "h-9 rounded border border-gray-300 bg-white px-2 text-sm";
export default function FxRates() {
  const { isAdmin } = usePermissions();
  const [rows, setRows] = useState<Rate[]>([]); const [base, setBase] = useState("ZAR");
  const [cur, setCur] = useState(""); const [rate, setRate] = useState("");
  const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const load = () => financeApi<{ base: string; rates: Rate[] }>("/fx").then((r) => { setRows(r.rates); setBase(r.base); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const save = async () => {
    setErr(""); setMsg("");
    try { await financeApi("/fx/" + cur.toUpperCase(), send("PUT", { rate: Number(rate) })); setMsg(cur.toUpperCase() + " saved."); setCur(""); setRate(""); load(); } catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="rounded border border-gray-200 bg-white p-4" data-testid="fx-rates">
      <div className="mb-1 text-sm font-semibold">Exchange rates</div>
      <div className="mb-3 text-xs text-gray-500">How many {base} one unit of a currency is worth. Rates are typed in by hand: update them when you need to. An invoice in another currency is converted at the rate in force the day it is issued, and stays at that rate.</div>
      {err && <div className="mb-2 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {msg && <div className="mb-2 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div>}
      <table className="mb-3 text-sm"><thead><tr className="text-left text-xs text-gray-500"><th className="pr-6">Currency</th><th className="pr-6">1 unit is worth ({base})</th><th>As of</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.currency}><td className="pr-6 font-medium">{r.currency}</td><td className="pr-6 tabular-nums">{r.rate}</td><td>{r.asOf}</td></tr>)}{!rows.length && <tr><td colSpan={3} className="text-gray-500">No other currency yet.</td></tr>}</tbody></table>
      {isAdmin && <div className="flex items-center gap-2">
        <input className={inp + " w-24 uppercase"} maxLength={3} placeholder="USD" value={cur} onChange={(e) => setCur(e.target.value.toUpperCase())} aria-label="Currency code" />
        <input className={inp + " w-32"} type="number" step="any" placeholder="18.50" value={rate} onChange={(e) => setRate(e.target.value)} aria-label="Rate" />
        <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-40" disabled={cur.length !== 3 || !(Number(rate) > 0)} onClick={save}>Set rate</button>
      </div>}
    </div>
  );
}
