import { useState, Fragment } from "react";
import { trimsApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, inputCls, useLoad } from "@/components/erp";
import { printTrimLabels, printTrimCard } from "@/lib/trimForms";

// Trims on hand by item, with the lots (each lot has a label). Print a label or a trim card, move a lot, count it.
export default function TrimStock() {
  const [q, setQ] = useState(""); const [open, setOpen] = useState<string | null>(null);
  const list = useLoad(() => trimsApi<any[]>("/stock?q=" + encodeURIComponent(q)), [q]);
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const move = async (l: any) => { const loc = window.prompt("Move " + l.barcode + " to which location?", l.location); if (loc === null) return; try { await trimsApi("/lots/" + l.id + "/relocate", send("POST", { location: loc })); setOk("Moved to " + (loc || "no location") + "."); list.reload(); } catch (e: any) { setErr(e.message); } };
  const count = async (l: any) => { const a = window.prompt("Counted quantity of " + l.barcode + " (system says " + l.balance + ")"); if (a === null || a === "") return; try { const r = await trimsApi<any>("/lots/" + l.id + "/stocktake", send("POST", { actual: Number(a) })); setOk(r.difference === 0 ? "Count matches the system." : "Count posted: difference " + r.difference + "."); list.reload(); } catch (e: any) { setErr(e.message); } };
  const rows = list.data || [];
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Trims stock" sub="Elastic, labels, thread, zips, packaging and spares: by item, then by lot."><input aria-label="Search trims" placeholder="Search code or name" className={inputCls + " !w-56"} value={q} onChange={(e) => setQ(e.target.value)} /></PageHead>
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Table head={["Code", "Item", "Kind", "On hand", "Minimum", "Lots", "Standard cost", ""]} empty="No trims in the system yet.">
        {rows.map((i) => (
          <Fragment key={i.id}>
            <tr className="border-t border-gray-100 hover:bg-gray-50" data-testid="trim-item">
              <td className="p-2 font-mono text-xs">{i.code}</td><td className="p-2 font-medium">{i.name}{i.colour ? " · " + i.colour : ""}</td><td className="p-2">{i.kind}</td>
              <td className={"p-2 tabular-nums " + (i.belowMin ? "font-semibold text-red-700" : "")}>{i.onHand.toLocaleString("en-ZA")} {i.uom}{i.belowMin ? " (below minimum)" : ""}</td><td className="p-2 tabular-nums">{i.minLevel ?? ""}</td>
              <td className="p-2"><button className="text-primary underline" onClick={() => setOpen(open === i.id ? null : i.id)}>{i.lots.length}</button></td><td className="p-2 tabular-nums">{i.stdCost ?? ""}</td>
              <td className="p-2"><Btn kind="plain" onClick={() => printTrimCard(i)}>Trim card</Btn></td>
            </tr>
            {open === i.id && i.lots.map((l: any) => (
              <tr key={l.id} className="bg-gray-50 text-xs" data-testid="trim-lot">
                <td className="p-2 pl-6 font-mono" colSpan={2}>{l.barcode} · lot {l.lotNo}{l.batchNo ? " / " + l.batchNo : ""}</td><td className="p-2">{l.warehouseId}</td><td className="p-2 tabular-nums">{l.balance.toLocaleString("en-ZA")} of {l.qty.toLocaleString("en-ZA")}</td>
                <td className="p-2">{l.location || "no location"}</td><td className="p-2">{l.grv}</td><td className="p-2 tabular-nums">{l.unitCost ?? ""}</td>
                <td className="p-2 whitespace-nowrap"><button className="mr-2 text-primary underline" onClick={() => printTrimLabels([l])}>Label</button><button className="mr-2 text-primary underline" onClick={() => move(l)}>Move</button><button className="text-primary underline" onClick={() => count(l)}>Count</button></td>
              </tr>
            ))}
          </Fragment>
        ))}
      </Table>
    </div>
  );
}
