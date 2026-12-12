import { useEffect, useState } from "react";
import { salesApi, send } from "@/lib/erpApi";
import { PageHead, Btn, Card, Notice, Field, inputCls, Table, useLoad } from "@/components/erp";

const blank = { id: "", name: "", code: "", vatNo: "", currency: "ZAR", paymentTermsDays: 30, vatTreatment: "STANDARD", shipTo: [] as any[], contacts: [] as any[], active: true };

export default function Customers() {
  const list = useLoad(() => salesApi("/customers"));
  const [sel, setSel] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState("");

  const save = async () => {
    setMsg(""); setOk("");
    try {
      const body = { ...sel, paymentTermsDays: Number(sel.paymentTermsDays) || 0 };
      const saved = sel.id ? await salesApi("/customers/" + sel.id, send("PUT", body)) : await salesApi("/customers", send("POST", body));
      setSel(saved); setOk("Saved."); list.reload(); setTimeout(() => setOk(""), 2500);
    } catch (e: any) { setMsg(e.message); }
  };
  const set = (k: string, v: any) => setSel({ ...sel, [k]: v });
  const setRow = (k: "shipTo" | "contacts", i: number, f: string, v: any) => set(k, sel[k].map((r: any, j: number) => (j === i ? { ...r, [f]: v } : r)));
  const cell = "w-full rounded border border-gray-200 px-1.5 py-1 text-sm";

  useEffect(() => { setMsg(""); }, [sel && sel.id]);

  return (
    <div className="p-4 md:p-6">
      <PageHead title="Customers" sub="Terms, VAT, delivery addresses and contacts.">
        <Btn onClick={() => setSel({ ...blank })}>New customer</Btn>
      </PageHead>
      <Notice>{list.err || msg}</Notice>
      <Notice kind="ok">{ok}</Notice>
      <div className="grid gap-4 xl:grid-cols-2">
        <Table head={["Code", "Customer", "Terms", "Styles", "Open jobs"]} empty={list.data ? "No customers yet." : "Loading"}>
          {(list.data || []).map((c: any) => (
            <tr key={c.id} className={"cursor-pointer border-t border-gray-100 hover:bg-gray-50 " + (sel && sel.id === c.id ? "bg-gray-50" : "")} onClick={() => setSel({ ...c })}>
              <td className="p-2"><span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs">{c.code}</span></td>
              <td className={"p-2 font-medium " + (c.active ? "" : "text-gray-400 line-through")}>{c.name}</td>
              <td className="p-2">{c.paymentTermsDays} days</td><td className="p-2">{c.styles}</td><td className="p-2">{c.openJobs}</td>
            </tr>
          ))}
        </Table>
        {sel && (
          <Card title={sel.id ? sel.name : "New customer"}>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Name"><input className={inputCls} value={sel.name} onChange={(e) => set("name", e.target.value)} /></Field>
              {sel.id && <Field label="Code"><input className={inputCls} value={sel.code} onChange={(e) => set("code", e.target.value)} /></Field>}
              <Field label="VAT number"><input className={inputCls} value={sel.vatNo} onChange={(e) => set("vatNo", e.target.value)} /></Field>
              <Field label="Payment terms (days)"><input className={inputCls} type="number" min={0} value={sel.paymentTermsDays} onChange={(e) => set("paymentTermsDays", e.target.value)} /></Field>
              <Field label="VAT treatment"><select className={inputCls} value={sel.vatTreatment} onChange={(e) => set("vatTreatment", e.target.value)}><option value="STANDARD">Standard (15%)</option><option value="ZERO">Zero rated</option></select></Field>
              <Field label="Currency"><input className={inputCls} value={sel.currency} maxLength={3} onChange={(e) => set("currency", e.target.value)} /></Field>
            </div>
            <h3 className="mb-1 mt-4 text-xs font-semibold  text-gray-500">Delivery addresses</h3>
            {sel.shipTo.map((r: any, i: number) => (
              <div key={i} className="mb-1 grid grid-cols-12 gap-1">
                <input className={cell + " col-span-2"} placeholder="Code" value={r.code} onChange={(e) => setRow("shipTo", i, "code", e.target.value)} />
                <input className={cell + " col-span-3"} placeholder="Name" value={r.name} onChange={(e) => setRow("shipTo", i, "name", e.target.value)} />
                <input className={cell + " col-span-5"} placeholder="Address" value={r.address} onChange={(e) => setRow("shipTo", i, "address", e.target.value)} />
                <label className="col-span-1 flex items-center gap-1 text-xs"><input type="checkbox" checked={!!r.dc} onChange={(e) => setRow("shipTo", i, "dc", e.target.checked)} />DC</label>
                <button className="col-span-1 text-xs text-red-700" onClick={() => set("shipTo", sel.shipTo.filter((_: any, j: number) => j !== i))}>Remove</button>
              </div>
            ))}
            <Btn kind="plain" onClick={() => set("shipTo", [...sel.shipTo, { code: "", name: "", address: "", dc: false }])}>Add address</Btn>
            <h3 className="mb-1 mt-4 text-xs font-semibold  text-gray-500">Contacts</h3>
            {sel.contacts.map((r: any, i: number) => (
              <div key={i} className="mb-1 grid grid-cols-12 gap-1">
                <input className={cell + " col-span-3"} placeholder="Name" value={r.name} onChange={(e) => setRow("contacts", i, "name", e.target.value)} />
                <input className={cell + " col-span-4"} placeholder="Email" value={r.email} onChange={(e) => setRow("contacts", i, "email", e.target.value)} />
                <input className={cell + " col-span-2"} placeholder="Phone" value={r.phone} onChange={(e) => setRow("contacts", i, "phone", e.target.value)} />
                <input className={cell + " col-span-2"} placeholder="Role" value={r.role} onChange={(e) => setRow("contacts", i, "role", e.target.value)} />
                <button className="col-span-1 text-xs text-red-700" onClick={() => set("contacts", sel.contacts.filter((_: any, j: number) => j !== i))}>Remove</button>
              </div>
            ))}
            <Btn kind="plain" onClick={() => set("contacts", [...sel.contacts, { name: "", email: "", phone: "", role: "" }])}>Add contact</Btn>
            <div className="mt-4 flex items-center gap-3">
              <Btn onClick={save} disabled={!sel.name.trim()}>Save</Btn>
              {sel.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sel.active} onChange={(e) => set("active", e.target.checked)} /> Active</label>}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
