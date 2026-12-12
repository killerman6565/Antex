import { useState } from "react";
import { JobLink } from "@/components/JobLink";
import { Link, useLocation } from "wouter";
import { cuttingApi, omApi, send } from "@/lib/erpApi";
import { SortSelect } from "@/components/SortSelect";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad, fmtDate } from "@/components/erp";

// Every cut sheet, and a way to make one from a job.
export default function CutSheets() {
  const [, go] = useLocation();
  const [status, setStatus] = useState("");
  const list = useLoad(() => cuttingApi<any[]>("/sheets" + (status ? "?status=" + status : "")), [status]);
  const jobs = useLoad(() => omApi<any[]>("/orders?scope=recent"));
  // Work still to do first, soonest delivery on top; closed sheets last. Changeable.
  const [sort, setSort] = useState("soonest");
  const shown = [...(list.data || [])].sort((a: any, b: any) => { const done = (x: any) => (x.status === "CLOSED" ? 1 : 0); if (sort === "newest") return Number(b.id) - Number(a.id); if (sort === "no") return String(a.jobNo).localeCompare(String(b.jobNo)); return done(a) - done(b) || String(a.due || "9999").localeCompare(String(b.due || "9999")); });
  const [orderId, setOrderId] = useState(""); const [err, setErr] = useState("");
  const make = async (another = false) => { setErr(""); try { const r = await cuttingApi<any>("/sheets/from-job", send("POST", { orderId: Number(orderId), another })); go("/sheets/" + r.id); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Cut sheets" sub="The cutting job for a job: fabric, lays, units cut, recuts, reconciliation." />
      <Notice>{err || list.err}</Notice>
      <Card title="Make a cut sheet from a job" className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Job"><select aria-label="Job" className={inputCls + " !w-80"} value={orderId} onChange={(e) => setOrderId(e.target.value)}><option value="">Choose</option>{(jobs.data || []).filter((o: any) => o.status !== "Dispatched" && o.status !== "Cancelled").map((o: any) => <option key={o.id} value={o.id}>{o.orderNo} · {o.client} · {o.styleName}</option>)}</select></Field>
          <Btn onClick={() => make(false)} disabled={!orderId}>Make cut sheet</Btn><Btn kind="plain" onClick={() => make(true)} disabled={!orderId}>Make another for this job</Btn>
        </div>
        <p className="mt-2 text-xs text-gray-500">Fabric lines and metres come from the style's bill of materials; the unit breakdown from the job's sizes.</p>
      </Card>
      <div className="mb-3 flex flex-wrap items-center gap-3"><SortSelect value={sort} onChange={setSort} options={[{ value: "soonest", label: "Soonest delivery first" }, { value: "newest", label: "Newest first" }, { value: "no", label: "Cut sheet number" }]} /><select aria-label="Status" className={inputCls + " !w-auto"} value={status} onChange={(e) => setStatus(e.target.value)}>{["", "DRAFT", "ISSUED", "CLOSED"].map((s) => <option key={s} value={s}>{s ? s[0] + s.slice(1).toLowerCase() : "Any status"}</option>)}</select></div>
      <Table head={["Cut sheet", "Job", "Customer", "Style", "Delivery", "Units", "Cut", "Planned m", "Used m", "Fabric", "Trims", "Status"]} empty="No cut sheets.">
        {shown.map((s) => (
          <tr key={s.id} className="border-t border-gray-100" data-testid="sheet-row">
            <td className="p-2 font-medium"><Link href={"/sheets/" + s.id} className="text-primary underline">{s.jobNo}</Link></td><td className="p-2"><JobLink id={s.orderId} no={s.orderNo} /></td><td className="p-2">{s.customer}</td><td className="p-2">{s.style}</td><td className="p-2 tabular-nums">{fmtDate(s.due)}</td>
            <td className="p-2 tabular-nums">{s.unitsRequired}</td><td className="p-2 tabular-nums">{s.unitsCut || ""}</td><td className="p-2 tabular-nums">{s.plannedMetres}</td><td className="p-2 tabular-nums">{s.usedMetres ?? ""}</td>
            <td className="p-2">{s.fabricIssued ? "Issued" : "Not issued"}</td><td className="p-2">{s.trims}</td><td className="p-2">{s.status[0] + s.status.slice(1).toLowerCase()}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
