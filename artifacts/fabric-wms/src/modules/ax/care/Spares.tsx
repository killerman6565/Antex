import { useState } from "react";
import { Btn, Card, Field, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { axApi, send, fmtRand } from "../shared";
import { Advanced } from "../mode";

type Spare = { id: number; code: string; name: string; onHand: number; minQty: number; unitCost: number | null; location: string; low: boolean };

export default function Spares() {
  const { data, err, reload } = useLoad<Spare[]>(() => axApi("/care/spares"), []);
  const [f, setF] = useState({ code: "", name: "", onHand: "0", minQty: "0", unitCost: "", location: "" }); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState("");
  const [adj, setAdj] = useState<{ id: number; v: string } | null>(null);
  const add = async () => { setBusy(true); setMsg(""); try { await axApi("/care/spares", send("POST", { ...f, onHand: Number(f.onHand), minQty: Number(f.minQty), unitCost: f.unitCost === "" ? null : Number(f.unitCost) })); setF({ code: "", name: "", onHand: "0", minQty: "0", unitCost: "", location: "" }); reload(); } catch (e: any) { setMsg(e.message || "Could not save."); } finally { setBusy(false); } };
  const adjust = async () => { if (!adj) return; setBusy(true); setMsg(""); try { await axApi("/care/spares/" + adj.id + "/adjust", send("POST", { delta: Number(adj.v) })); setAdj(null); reload(); } catch (e: any) { setMsg(e.message || "Could not save."); } finally { setBusy(false); } };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const low = (data || []).filter((s) => s.low).length;
  return (
    <div className="space-y-4">
      <Card title="Add a spare part">
        <form className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <Field label="Code"><input className={inputCls} value={f.code} maxLength={30} onChange={set("code")} required /></Field>
          <Field label="Name"><input className={inputCls} value={f.name} maxLength={80} onChange={set("name")} required /></Field>
          <Field label="On hand"><input type="number" min="0" className={inputCls} value={f.onHand} onChange={set("onHand")} /></Field>
          <Field label="Minimum to keep"><input type="number" min="0" className={inputCls} value={f.minQty} onChange={set("minQty")} /></Field>
          <Advanced><Field label="Cost each (rand)"><input type="number" min="0" step="0.01" className={inputCls} value={f.unitCost} onChange={set("unitCost")} /></Field></Advanced>
          <div className="self-end"><Btn disabled={busy || !f.code || !f.name}>Add</Btn></div>
        </form>
      </Card>
      <Card title={"Spares" + (low ? ": " + low + " below the minimum" : "")}><Notice>{err || msg}</Notice>
        <Table head={["Code", "Part", "On hand", "Minimum", "", ""]} empty={data ? "No spare parts yet." : "Loading..."}>
          {(data || []).map((s) => (
            <tr key={s.id} className="border-t border-gray-100">
              <td className="p-2 font-medium">{s.code}</td><td className="p-2">{s.name}{s.unitCost !== null && <span className="ml-2 text-xs text-gray-500">{fmtRand(s.unitCost)} each</span>}</td>
              <td className="p-2 tabular-nums">{s.onHand}</td><td className="p-2 tabular-nums">{s.minQty}</td>
              <td className="p-2">{s.low ? <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800">■ Below minimum, reorder</span> : <span className="text-xs text-green-800">OK</span>}</td>
              <td className="p-2">{adj?.id === s.id ? <div className="flex items-end gap-2"><Field label="Add (or minus to take off)"><input autoFocus type="number" className={inputCls + " !w-28"} value={adj.v} onChange={(e) => setAdj({ id: s.id, v: e.target.value })} /></Field><Btn disabled={busy || !adj.v} onClick={() => void adjust()}>Save</Btn><Btn kind="plain" onClick={() => setAdj(null)}>Cancel</Btn></div> : <Btn kind="plain" onClick={() => setAdj({ id: s.id, v: "" })}>Stock in or out</Btn>}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
