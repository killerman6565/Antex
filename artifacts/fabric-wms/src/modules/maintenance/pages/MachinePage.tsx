import MachineActions from "@/modules/maintenance/pages/MachineActions";
import { Link } from "wouter";
import { maintenanceApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Badge, useLoad } from "@/components/erp";
import { printMachineCard } from "@/lib/maintenanceForms";

// One machine's history: breakdowns, services and moves.
export default function MachinePage({ id }: { id: string }) {
  const m = useLoad(() => maintenanceApi<any>("/machines/" + id), [id]);
  if (m.err) return <div className="p-6"><Notice>{m.err}</Notice><Link href="/" className="text-primary underline">Back to machines</Link></div>;
  const d = m.data; if (!d) return <div className="p-6 text-sm text-gray-500">Loading...</div>;
  return (
    <div className="p-4 md:p-6">
      <PageHead title={d.assetNo} sub={d.typeName + " · serial " + (d.serial || "not recorded") + " · " + (d.lineName || "not on a line")}><Badge value={d.status === "in_service" ? "received" : d.status === "in_repair" ? "late" : "pending"} /><Btn kind="plain" onClick={() => printMachineCard(d)}>Print machine card</Btn></PageHead>
      <MachineActions m={d} onChanged={() => m.reload()} />
      <h2 className="mb-1 text-sm font-semibold">Breakdowns</h2>
      <Table head={["Report", "Problem", "Reported", "Fixed", "Minutes down", "Mechanic", "Comment"]} empty="No breakdowns on record.">{d.breakdownList.map((b: any) => <tr key={b.id} className="border-t border-gray-100"><td className="p-2 font-medium">{b.brNo}</td><td className="p-2">{b.reason}</td><td className="p-2 text-xs">{String(b.reportedAt).slice(0, 16).replace("T", " ")}</td><td className="p-2 text-xs">{b.fixedAt ? String(b.fixedAt).slice(0, 16).replace("T", " ") : <span className="text-red-700">open</span>}</td><td className="p-2 tabular-nums">{b.minutesDown ?? ""}</td><td className="p-2">{b.mechanic}</td><td className="p-2 text-xs">{b.comment}</td></tr>)}</Table>
      <h2 className="mb-1 mt-5 text-sm font-semibold">Services</h2>
      <Table head={["Done", "Service", "By", "Items failed", "Notes"]} empty="No services recorded.">{d.serviceList.map((s: any) => <tr key={s.id} className="border-t border-gray-100"><td className="p-2 tabular-nums">{s.doneAt}</td><td className="p-2">{s.schedule}</td><td className="p-2">{s.by}</td><td className={"p-2 tabular-nums " + (s.failedItems ? "font-semibold text-red-700" : "")}>{s.failedItems}</td><td className="p-2 text-xs">{s.notes}</td></tr>)}</Table>
      <h2 className="mb-1 mt-5 text-sm font-semibold">Moves</h2>
      <Table head={["When", "From", "To", "By"]} empty="Never moved.">{d.moves.map((x: any, i: number) => <tr key={i} className="border-t border-gray-100"><td className="p-2 text-xs">{String(x.at).slice(0, 16).replace("T", " ")}</td><td className="p-2">{x.from}</td><td className="p-2">{x.to}</td><td className="p-2">{x.by}</td></tr>)}</Table>
    </div>
  );
}
