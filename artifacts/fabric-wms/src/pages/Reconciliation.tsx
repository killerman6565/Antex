import { useState } from "react";
import { stockApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Card, useLoad } from "@/components/erp";

// The ledger against the rolls: every roll's balance and what the ledger holds for it. A difference means a balance changed without a ledger row.
export default function Reconciliation() {
  const r = useLoad(() => stockApi<any>("/reconciliation"));
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const correct = async (rollId: string) => { const note = window.prompt("Why is the ledger being corrected for " + rollId + "?"); if (!note) return; setErr(""); setOk(""); try { await stockApi("/reconciliation/correct", send("POST", { rollId, note })); setOk("Ledger corrected for " + rollId + "."); r.reload(); } catch (e: any) { setErr(e.message); } };
  const d = r.data;
  return (
    <div className="mx-auto max-w-5xl p-4 md:p-6">
      <PageHead title="Ledger reconciliation" sub="Every roll's balance against what the stock ledger holds for it." />
      <Notice>{err || r.err}</Notice><Notice kind="ok">{ok}</Notice>
      {d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="recon-tiles">
            <Card><div className="text-xs  text-gray-500">Rolls checked</div><div className="text-2xl font-semibold">{d.rollsChecked}</div></Card>
            <Card><div className="text-xs  text-gray-500">Match</div><div className="text-2xl font-semibold text-green-700">{d.matched}</div></Card>
            <Card><div className="text-xs  text-gray-500">Differ</div><div className={"text-2xl font-semibold " + (d.differences.length ? "text-red-700" : "")}>{d.differences.length}</div></Card>
            <Card><div className="text-xs  text-gray-500">Trim lots below zero</div><div className="text-2xl font-semibold">{d.negativeLots.length}</div></Card>
          </div>
          <Table head={["Roll", "Fabric", "Bin", "Roll balance", "Ledger", "Difference", "Last posted", ""]} empty="Every roll matches its ledger.">
            {d.differences.map((x: any) => <tr key={x.rollId} className="border-t border-gray-100" data-testid="recon-row"><td className="p-2 font-mono text-xs">{x.rollId}</td><td className="p-2">{x.type}</td><td className="p-2">{x.location}</td><td className="p-2 tabular-nums">{x.rollBalance}</td><td className="p-2 tabular-nums">{x.ledgerBalance}</td><td className="p-2 tabular-nums font-semibold text-red-700">{x.difference}</td><td className="p-2 text-xs">{String(x.lastPosted || "").slice(0, 16).replace("T", " ")}</td><td className="p-2"><button className="text-xs text-primary underline" onClick={() => correct(x.rollId)}>Correct the ledger</button></td></tr>)}
          </Table>
          <p className="mt-2 text-xs text-gray-500">Correcting posts one ledger row so the ledger equals the roll (the roll is taken as right). To change the roll itself use a stock adjustment.</p>
        </>
      )}
    </div>
  );
}
