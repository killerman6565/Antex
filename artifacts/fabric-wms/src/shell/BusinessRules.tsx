import { useEffect, useState } from "react";
import { rootApi, send } from "@/lib/erpApi";
import { usePermissions } from "@/lib/permissions";
import FxRates from "@/modules/finance/components/FxRates";

// Settings, Business rules: the numbers a factory sets for itself (lead times behind the delivery prediction, invoice and accounting choices,
// after-costing basis) and the exchange rates. The server holds the defaults and the limits (appSettings.ts); this page only edits them.
type Def = { key: string; group: string; label: string; help: string; kind: "int" | "num" | "choice" | "text"; def: any; min?: number; max?: number; pattern?: string; choices?: { value: string; label: string }[]; value: any };
const inp = "h-9 rounded border border-gray-300 bg-white px-2 text-sm";

export default function BusinessRules() {
  const { isAdmin } = usePermissions();
  const [defs, setDefs] = useState<Def[]>([]);
  const [vals, setVals] = useState<Record<string, any>>({});
  const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [dirty, setDirty] = useState(false);
  const load = () => rootApi<{ defs: Def[] }>("/app-settings").then((r) => { setDefs(r.defs); setVals(Object.fromEntries(r.defs.map((d) => [d.key, d.value]))); setDirty(false); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const groups = Array.from(new Set(defs.map((d) => d.group)));
  const save = async () => {
    setErr(""); setMsg("");
    try { await rootApi("/app-settings", send("PUT", { settings: vals })); setMsg("Saved."); load(); } catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="space-y-4" data-testid="business-rules">
      {err && <div className="rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {msg && <div className="rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800" data-testid="rules-saved">{msg}</div>}
      {groups.map((g) => (
        <div key={g} className="rounded border border-gray-200 bg-white p-4">
          <div className="mb-3 text-sm font-semibold">{g}</div>
          <div className="space-y-4">
            {defs.filter((d) => d.group === g).map((d) => (
              <label key={d.key} className="block">
                <div className="mb-0.5 text-sm font-medium">{d.label}</div>
                {d.kind === "choice" ? (
                  <select className={inp} disabled={!isAdmin} value={vals[d.key] ?? d.def} onChange={(e) => { setVals({ ...vals, [d.key]: e.target.value }); setDirty(true); }} aria-label={d.label}>
                    {d.choices!.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                ) : d.kind === "text" ? (
                  <input className={inp + " w-32" + (d.key === "finance.baseCurrency" ? " uppercase" : "")} disabled={!isAdmin} maxLength={d.key === "finance.baseCurrency" ? 3 : 20} value={vals[d.key] ?? ""} onChange={(e) => { setVals({ ...vals, [d.key]: d.key === "finance.baseCurrency" ? e.target.value.toUpperCase() : e.target.value }); setDirty(true); }} aria-label={d.label} />
                ) : (
                  <input className={inp + " w-32"} type="number" disabled={!isAdmin} min={d.min} max={d.max} step={d.kind === "int" ? 1 : "any"} value={vals[d.key] ?? ""} onChange={(e) => { setVals({ ...vals, [d.key]: e.target.value === "" ? "" : Number(e.target.value) }); setDirty(true); }} aria-label={d.label} />
                )}
                <div className="mt-0.5 max-w-2xl text-xs text-gray-500">{d.help}{" "}<span className="text-gray-400">Starting value: {d.kind === "choice" ? (d.choices!.find((c) => c.value === d.def) || { label: d.def }).label : String(d.def)}.</span></div>
              </label>
            ))}
          </div>
        </div>
      ))}
      <div><button className="rounded bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-40" disabled={!isAdmin || !dirty} onClick={save}>Save business rules</button>{!isAdmin && <span className="ml-3 text-xs text-gray-500">Only administrators can change these.</span>}</div>
      <FxRates />
    </div>
  );
}
