import { useState } from "react";
import { stockApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad } from "@/components/erp";

// Items: everything bought and kept. A fabric item appears by itself when a roll of it is received; trims and the rest are added here or from a PO line.
const KINDS = ["fabric", "trim", "packaging", "service", "spare"];
export default function Items({ initialKind = "" }: { initialKind?: string }) {
  const [kind, setKind] = useState(initialKind); const [q, setQ] = useState("");
  const list = useLoad(() => stockApi<any[]>("/items?" + new URLSearchParams({ ...(kind && { kind }), ...(q && { q }) }).toString()), [kind, q]);
  const vendors = useLoad(() => fetch("/api/purchasing/vendors").then((r) => r.json()));
  const [f, setF] = useState({ code: "", name: "", kind: initialKind || "trim", uom: "each", colour: "", stdCost: "", minLevel: "", reorderLevel: "", vendorId: "", nominated: false });
  const [err, setErr] = useState(""); const [ok, setOk] = useState(""); const [open, setOpen] = useState(false);
  const add = async () => {
    setErr(""); setOk("");
    try {
      await stockApi("/items", send("POST", { ...f, stdCost: f.stdCost === "" ? null : Number(f.stdCost), minLevel: f.minLevel === "" ? null : Number(f.minLevel), reorderLevel: f.reorderLevel === "" ? null : Number(f.reorderLevel) }));
      setOk("Item added."); setF({ ...f, code: "", name: "" }); list.reload();
    } catch (e: any) { setErr(e.message); }
  };
  const saveCost = async (id: string, v: string) => { try { await stockApi("/items/" + id, send("PUT", { stdCost: v === "" ? null : Number(v) })); list.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6">
      <PageHead title="Items" sub="What we buy and keep: fabric qualities, trims, packaging, spares.">
        <Btn onClick={() => setOpen(!open)}>{open ? "Close" : "New item"}</Btn>
      </PageHead>
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      {open && (
        <Card title="New item" className="mb-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Field label="Code"><input aria-label="Item code" className={inputCls} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
            <Field label="Name" className="md:col-span-2"><input aria-label="Item name" className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Kind"><select aria-label="Item kind" className={inputCls} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value, uom: e.target.value === "fabric" ? "m" : "each" })}>{KINDS.map((k) => <option key={k}>{k}</option>)}</select></Field>
            <Field label="Unit"><input className={inputCls} value={f.uom} onChange={(e) => setF({ ...f, uom: e.target.value })} /></Field>
            <Field label="Colour"><input className={inputCls} value={f.colour} onChange={(e) => setF({ ...f, colour: e.target.value })} /></Field>
            <Field label="Standard cost"><input type="number" min={0} step="0.01" className={inputCls} value={f.stdCost} onChange={(e) => setF({ ...f, stdCost: e.target.value })} /></Field>
            <Field label="Minimum level"><input type="number" min={0} className={inputCls} value={f.minLevel} onChange={(e) => setF({ ...f, minLevel: e.target.value })} /></Field>
            <Field label="Reorder level"><input type="number" min={0} className={inputCls} value={f.reorderLevel} onChange={(e) => setF({ ...f, reorderLevel: e.target.value })} /></Field>
            <Field label="Usual vendor"><select className={inputCls} value={f.vendorId} onChange={(e) => setF({ ...f, vendorId: e.target.value })}><option value="">None</option>{(vendors.data || []).map((v: any) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Field>
            <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.nominated} onChange={(e) => setF({ ...f, nominated: e.target.checked })} />Customer nominated</label>
          </div>
          <div className="mt-3"><Btn onClick={add} disabled={!f.code.trim() || !f.name.trim()}>Add item</Btn></div>
        </Card>
      )}
      <div className="mb-3 flex gap-2">
        <select aria-label="Kind filter" className={inputCls + " !w-auto"} value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All kinds</option>{KINDS.map((k) => <option key={k}>{k}</option>)}</select>
        <input aria-label="Search items" placeholder="Search code or name" className={inputCls + " !w-60"} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Table head={["Code", "Name", "Kind", "Unit", "On hand", "On order", "Min level", "Standard cost", "Vendor"]} empty="No items.">
        {(list.data || []).map((i) => (
          <tr key={i.id} className="border-t border-gray-100">
            <td className="p-2 font-mono text-xs">{i.code}</td><td className="p-2 font-medium">{i.name}{i.colour ? " · " + i.colour : ""}</td><td className="p-2">{i.kind}</td><td className="p-2">{i.uom}</td>
            <td className={"p-2 tabular-nums " + (i.belowMin ? "font-semibold text-red-700" : "")}>{(i.onHand ?? 0).toLocaleString("en-ZA")}</td><td className="p-2 tabular-nums">{(i.onOrder ?? 0).toLocaleString("en-ZA")}</td>
            <td className="p-2 tabular-nums">{i.minLevel ?? ""}</td>
            <td className="p-2"><input aria-label={"Standard cost " + i.code} type="number" min={0} step="0.01" className={inputCls + " !w-24"} defaultValue={i.stdCost ?? ""} onBlur={(e) => { if (String(i.stdCost ?? "") !== e.target.value) saveCost(i.id, e.target.value); }} /></td>
            <td className="p-2">{i.vendorName}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
