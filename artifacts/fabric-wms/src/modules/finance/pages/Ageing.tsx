import { useState } from "react";
import { financeApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, inputCls, useLoad, fmtMoney } from "@/components/erp";
import { printStatement, printRemittance } from "@/lib/financeForms";

// Who owes us (receivables) or whom we owe (payables), by how late. The buckets are days past the due date, and they always add up to the total owing.
export default function Ageing({ dir }: { dir: "out" | "in" }) {
  const [asOf, setAsOf] = useState("");
  const ar = dir === "out";
  const d = useLoad(() => financeApi<any>("/" + (ar ? "ar" : "ap") + (asOf ? "?asOf=" + asOf : "")), [dir, asOf]);
  const [err, setErr] = useState("");
  const paper = async (id: string) => { setErr(""); try { if (ar) printStatement(await financeApi<any>("/statement/" + id + (asOf ? "?asOf=" + asOf : ""))); else printRemittance(await financeApi<any>("/remittance/" + id)); } catch (e: any) { setErr(e.message); } };
  const x = d.data; const cols: [string, string][] = [["current", "Not yet due"], ["d1_30", "1 to 30"], ["d31_60", "31 to 60"], ["d61_90", "61 to 90"], ["d90p", "Over 90"]];
  return (
    <div className="p-4 md:p-6">
      <PageHead title={ar ? "Receivables" : "Payables"} sub={ar ? "What customers owe us, by days past due." : "What we owe suppliers and contractors, by days past due."}>
        <label className="text-sm">As at <input aria-label="As at" type="date" className={inputCls + " !w-40"} value={asOf} onChange={(e) => setAsOf(e.target.value)} /></label>
      </PageHead>
      <Notice>{err || d.err}</Notice>
      {x && <Table head={[ar ? "Customer" : "Supplier", ...cols.map((c) => c[1]), "Total", ...(ar ? [] : ["Disputed"]), ""]} empty="Nothing is owing.">
        {x.rows.map((r: any) => <tr key={r.counterpartyId} className="border-t border-gray-100" data-testid="ageing-row"><td className="p-2 font-medium">{r.name}</td>{cols.map(([k]) => <td key={k} className={"p-2 tabular-nums " + (k === "d90p" && r[k] > 0 ? "text-red-700" : "")}>{r[k] ? fmtMoney(r[k]) : ""}</td>)}<td className="p-2 tabular-nums font-semibold">{fmtMoney(r.total)}</td>{!ar && <td className="p-2 tabular-nums text-xs">{r.disputed ? fmtMoney(r.disputed) : ""}</td>}<td className="p-2"><Btn kind="plain" onClick={() => paper(r.counterpartyId)}>{ar ? "Statement" : "Remittance"}</Btn></td></tr>)}
        {x.rows.length > 0 && <tr className="border-t-2 border-gray-300 bg-gray-50 font-semibold" data-testid="ageing-total"><td className="p-2">Total</td>{cols.map(([k]) => <td key={k} className="p-2 tabular-nums">{fmtMoney(x.totals[k])}</td>)}<td className="p-2 tabular-nums">{fmtMoney(x.totals.total)}</td>{!ar && <td className="p-2 tabular-nums text-xs">{fmtMoney(x.totals.disputed)}</td>}<td></td></tr>}
      </Table>}
    </div>
  );
}
