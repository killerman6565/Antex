import { useState } from "react";
import { Btn, Card, Notice, inputCls, useLoad } from "@/components/erp";
import { salesApi, send } from "@/lib/erpApi";

// Settings, Customer list: the commercial side of the same customers (terms, currency, VAT). The names above and these terms are one record: Sales, invoices and the portal read them from here.
type Cust = { id: string; code: string; name: string; vatNo: string; currency: string; paymentTermsDays: number; vatTreatment: string; active: boolean; jobs?: number; openJobs?: number };

export default function CustomerTerms() {
  const d = useLoad<Cust[]>(() => salesApi("/customers"), []);
  const [edit, setEdit] = useState<Record<string, Partial<Cust>>>({});
  const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const rows = d.data || [];
  const val = <K extends keyof Cust>(c: Cust, k: K): Cust[K] => (edit[c.id] && edit[c.id][k] !== undefined ? (edit[c.id][k] as Cust[K]) : c[k]);
  const set = (c: Cust, patch: Partial<Cust>) => setEdit((p) => ({ ...p, [c.id]: { ...(p[c.id] || {}), ...patch } }));
  const save = async (c: Cust) => {
    setErr(""); setMsg("");
    try { await salesApi("/customers/" + c.id, send("PUT", edit[c.id])); setEdit((p) => { const n = { ...p }; delete n[c.id]; return n; }); setMsg("Saved " + c.name); d.reload(); } catch (e: any) { setErr(e.message || "Could not save"); }
  };
  return (
    <Card title="Terms for each customer">
      <p className="mb-3 text-xs text-gray-600">Payment terms, currency and VAT are kept once, here. Invoices take their due date, currency and VAT from this; Sales shows the same card with contacts and delivery addresses.</p>
      {err && <Notice>{err}</Notice>}{msg && <Notice kind="ok">{msg}</Notice>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="customer-terms">
          <thead><tr className="text-left text-xs text-gray-500"><th className="p-1">Customer</th><th className="p-1">Code</th><th className="p-1">Terms (days)</th><th className="p-1">Currency</th><th className="p-1">VAT no</th><th className="p-1">VAT</th><th className="p-1" /></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className={"border-t border-gray-100 " + (c.active ? "" : "text-gray-400")}>
                <td className="p-1 font-medium">{c.name}</td>
                <td className="p-1"><input className={inputCls + " !w-20"} value={val(c, "code")} onChange={(e) => set(c, { code: e.target.value })} aria-label={"Code " + c.name} /></td>
                <td className="p-1"><input className={inputCls + " !w-20"} type="number" value={val(c, "paymentTermsDays")} onChange={(e) => set(c, { paymentTermsDays: Number(e.target.value) })} aria-label={"Terms " + c.name} /></td>
                <td className="p-1"><input className={inputCls + " !w-20"} value={val(c, "currency")} onChange={(e) => set(c, { currency: e.target.value })} aria-label={"Currency " + c.name} /></td>
                <td className="p-1"><input className={inputCls + " !w-36"} value={val(c, "vatNo")} onChange={(e) => set(c, { vatNo: e.target.value })} aria-label={"VAT number " + c.name} /></td>
                <td className="p-1"><select className={inputCls + " !w-28"} value={val(c, "vatTreatment")} onChange={(e) => set(c, { vatTreatment: e.target.value })} aria-label={"VAT treatment " + c.name}><option value="STANDARD">Standard</option><option value="ZERO">Zero rated</option></select></td>
                <td className="p-1">{edit[c.id] && <Btn onClick={() => save(c)}>Save</Btn>}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td className="p-2 text-gray-500" colSpan={7}>No customers yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
