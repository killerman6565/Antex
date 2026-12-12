import { useState } from "react";
import { Link } from "wouter";
import { useLoad, Notice, Table, Btn, Field, inputCls, Card } from "@/components/erp";
import { KioskShell } from "@/modules/kiosk/KioskModule";
import { rootApi, send } from "@/lib/erpApi";

// Stations: where the tablets are. A tablet signs in with the operator role and one of these (set on the user in Settings, Users), and then only that station's screen opens.
const KINDS = [["line", "Sewing line"], ["cutting", "Cutting table"], ["examining", "Examining table"], ["packing", "Packing station"], ["gate", "Gate"], ["store", "Fabric store"], ["trims", "Trims store"], ["quality", "Quality inspector"], ["workshop", "Workshop (mechanic)"]];
export default function Stations() {
  const list = useLoad(() => fetch("/api/kiosk/stations?all=1").then((r) => r.json()) as Promise<any[]>);
  const lines = useLoad(() => rootApi<any>("/robot/config"));
  const [f, setF] = useState({ name: "", kind: "line", lineId: "" }); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const run = async (fn: () => Promise<any>, msg: string) => { setErr(""); setOk(""); try { await fn(); setOk(msg); list.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <KioskShell title="Stations">
      <p className="mb-3"><Link href="/" className="text-sm text-primary underline">Back to the kiosk</Link></p>
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Card title="Add a station" className="mb-4"><div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Field label="Name"><input aria-label="Station name" className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Kind"><select aria-label="Station kind" className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{KINDS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        {f.kind === "line" && <Field label="Line"><select aria-label="Station line" className={inputCls} value={f.lineId} onChange={(e) => setF({ ...f, lineId: e.target.value })}><option value="">Choose</option>{((lines.data && lines.data.lines) || []).map((l: any) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}
        <div className="flex items-end"><Btn onClick={() => run(async () => { await rootApi("/kiosk/stations", send("POST", f)); setF({ ...f, name: "" }); }, "Station added.")} disabled={!f.name || (f.kind === "line" && !f.lineId)}>Add</Btn></div></div></Card>
      <Table head={["Station", "Kind", "Line", "Active", ""]} empty="No stations yet.">
        {(list.data || []).map((s) => <tr key={s.id} className="border-t border-gray-100" data-testid="station-row"><td className="p-2 font-medium">{s.name}</td><td className="p-2">{(KINDS.find((k) => k[0] === s.kind) || [])[1]}</td><td className="p-2 text-xs">{s.lineId}</td><td className="p-2">{s.active ? "Yes" : "No"}</td>
          <td className="p-2 text-xs"><Link href={"/s/" + s.id} className="mr-3 text-primary underline">Open</Link><button className="text-red-700 underline" onClick={() => run(() => rootApi("/kiosk/stations/" + s.id, send("DELETE")), "Removed.")}>Remove</button></td></tr>)}
      </Table>
    </KioskShell>
  );
}
