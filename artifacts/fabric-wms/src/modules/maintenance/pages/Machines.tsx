import { printMachineLabels } from "@/lib/maintenanceForms";
import { useState } from "react";
import { Link } from "wouter";
import { maintenanceApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad } from "@/components/erp";

// Every machine: where it is, whether it is working, and a way to add one or move one between lines.
const BADGE: Record<string, string> = { in_service: "received", in_repair: "late", spare: "pending", disposed: "cancelled" };
const LABEL: Record<string, string> = { in_service: "In service", in_repair: "In repair", spare: "Spare", disposed: "Disposed" };
export default function Machines() {
  const lk = useLoad(() => maintenanceApi<any>("/lookups"));
  const [fl, setFl] = useState({ lineId: "", status: "", typeId: "", q: "" });
  const qs = new URLSearchParams(Object.fromEntries(Object.entries(fl).filter(([, v]) => v))).toString();
  const list = useLoad(() => maintenanceApi<any[]>("/machines" + (qs ? "?" + qs : "")), [qs]);
  const [f, setF] = useState({ machineTypeId: "", lineId: "", serial: "", purchasedAt: "", status: "in_service" }); const [open, setOpen] = useState(false);
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const add = async () => { setErr(""); setOk(""); try { const m = await maintenanceApi<any>("/machines", send("POST", f)); setOk("Registered as " + m.assetNo + "."); setF({ ...f, serial: "" }); list.reload(); } catch (e: any) { setErr(e.message); } };
  const move = async (m: any, to: string) => { setErr(""); setOk(""); try { await maintenanceApi("/machines/" + m.id + "/move", send("POST", { toLineId: to })); setOk(m.assetNo + " moved."); list.reload(); } catch (e: any) { setErr(e.message); } };
  const L = lk.data ? lk.data.lines : [], T = lk.data ? lk.data.machineTypes : [];
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Machines" sub="One row for each machine, with its asset number."><Btn kind="plain" onClick={() => printMachineLabels((list.data || []).map((m: any) => ({ assetNo: m.assetNo, typeName: m.typeName, lineName: m.lineName })))} data-testid="print-labels">Print QR labels</Btn><Btn onClick={() => setOpen(!open)}>{open ? "Close" : "Register a machine"}</Btn></PageHead>
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      {open && (
        <Card title="Register a machine" className="mb-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Field label="Type"><select aria-label="Machine type" className={inputCls} value={f.machineTypeId} onChange={(e) => setF({ ...f, machineTypeId: e.target.value })}><option value="">Choose</option>{T.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
            <Field label="Line"><select aria-label="New machine line" className={inputCls} value={f.lineId} onChange={(e) => setF({ ...f, lineId: e.target.value })}><option value="">Not on a line</option>{L.map((l: any) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
            <Field label="Serial number"><input aria-label="Serial" className={inputCls} value={f.serial} onChange={(e) => setF({ ...f, serial: e.target.value })} /></Field>
            <Field label="Bought"><input type="date" className={inputCls} value={f.purchasedAt} onChange={(e) => setF({ ...f, purchasedAt: e.target.value })} /></Field>
            <Field label="Status"><select className={inputCls} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>{["in_service", "spare", "in_repair"].map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}</select></Field>
          </div>
          <div className="mt-3"><Btn onClick={add} disabled={!f.machineTypeId}>Register</Btn></div>
        </Card>
      )}
      <div className="mb-3 flex flex-wrap gap-2">
        <select aria-label="Line filter" className={inputCls + " !w-auto"} value={fl.lineId} onChange={(e) => setFl({ ...fl, lineId: e.target.value })}><option value="">All lines</option>{L.map((l: any) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        <select aria-label="Status filter" className={inputCls + " !w-auto"} value={fl.status} onChange={(e) => setFl({ ...fl, status: e.target.value })}><option value="">Any status</option>{Object.entries(LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select aria-label="Type filter" className={inputCls + " !w-auto"} value={fl.typeId} onChange={(e) => setFl({ ...fl, typeId: e.target.value })}><option value="">All types</option>{T.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        <input aria-label="Search machines" placeholder="Asset number, serial or type" className={inputCls + " !w-56"} value={fl.q} onChange={(e) => setFl({ ...fl, q: e.target.value })} />
      </div>
      <Table head={["Asset", "Type", "Serial", "Line", "Status", "Breakdowns", "Last service", "Move to"]} empty="No machines match.">
        {(list.data || []).map((m) => (
          <tr key={m.id} className="border-t border-gray-100" data-testid="machine-row">
            <td className="p-2 font-medium"><Link href={"/machines/" + m.id} className="text-primary underline">{m.assetNo}</Link></td><td className="p-2">{m.typeName}</td><td className="p-2 text-xs">{m.serial}</td><td className="p-2">{m.lineName || <span className="text-gray-500">not on a line</span>}</td>
            <td className="p-2"><Badge value={BADGE[m.status] || "pending"} /> <span className="text-xs text-gray-500">{LABEL[m.status]}{m.openBreakdowns ? " · open breakdown" : ""}</span></td><td className="p-2 tabular-nums">{m.breakdowns}</td><td className="p-2 tabular-nums text-xs">{m.lastService || ""}</td>
            <td className="p-2"><select aria-label={"Move " + m.assetNo} className={inputCls + " !w-36"} value="" onChange={(e) => e.target.value !== "" && move(m, e.target.value === "-" ? "" : e.target.value)}><option value="">Choose</option><option value="-">Off the lines</option>{L.filter((l: any) => l.id !== m.lineId).map((l: any) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
