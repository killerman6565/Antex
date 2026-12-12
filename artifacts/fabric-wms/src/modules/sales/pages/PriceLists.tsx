import { useState } from "react";
import { salesApi, plmApi, send } from "@/lib/erpApi";
import { PageHead, Btn, Card, Notice, Field, inputCls, Table, useLoad, fmtDate, fmtMoney } from "@/components/erp";

export default function PriceLists() {
  const lists = useLoad(() => salesApi("/price-lists"));
  const customers = useLoad(() => salesApi("/customers"));
  const org = useLoad(() => plmApi("/organisation"));
  const styles = useLoad(() => plmApi("/styles"));
  const [open, setOpen] = useState<number | null>(null);
  const [edit, setEdit] = useState<any>(null);
  const [msg, setMsg] = useState("");

  const save = async () => {
    setMsg("");
    try {
      const body = { ...edit, lines: edit.lines.map((l: any) => ({ styleId: l.styleId, price: Number(l.price) })) };
      if (edit.id) await salesApi("/price-lists/" + edit.id, send("PUT", body)); else await salesApi("/price-lists", send("POST", body));
      setEdit(null); lists.reload();
    } catch (e: any) { setMsg(e.message); }
  };
  const customerStyles = (edit && (styles.data || []).filter((s: any) => !edit.customerId || s.customer.id === edit.customerId)) || [];
  const cell = "rounded border border-gray-200 px-1.5 py-1 text-sm";

  return (
    <div className="p-4 md:p-6">
      <PageHead title="Price lists" sub="What each customer pays per style, for a season.">
        <Btn onClick={() => setEdit({ id: 0, name: "", customerId: "", seasonId: "", validFrom: "", validTo: "", lines: [] })}>New price list</Btn>
      </PageHead>
      <Notice>{lists.err || msg}</Notice>
      {edit && (
        <Card title={edit.id ? "Edit price list" : "New price list"} className="mb-4">
          <div className="grid gap-3 md:grid-cols-5">
            <Field label="Name"><input className={inputCls} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Customer"><select className={inputCls} value={edit.customerId} onChange={(e) => setEdit({ ...edit, customerId: e.target.value, lines: [] })}><option value="">Choose</option>{(customers.data || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Season"><select className={inputCls} value={edit.seasonId} onChange={(e) => setEdit({ ...edit, seasonId: e.target.value })}><option value="">None</option>{(org.data?.seasons || []).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label="Valid from"><input className={inputCls} type="date" value={edit.validFrom || ""} onChange={(e) => setEdit({ ...edit, validFrom: e.target.value })} /></Field>
            <Field label="Valid to"><input className={inputCls} type="date" value={edit.validTo || ""} onChange={(e) => setEdit({ ...edit, validTo: e.target.value })} /></Field>
          </div>
          <table className="mt-3 w-full text-sm"><tbody>
            {edit.lines.map((l: any, i: number) => (
              <tr key={i}>
                <td className="py-1 pr-2"><select className={cell + " w-full"} value={l.styleId} onChange={(e) => setEdit({ ...edit, lines: edit.lines.map((x: any, j: number) => (j === i ? { ...x, styleId: e.target.value } : x)) })}><option value="">Choose a style</option>{customerStyles.map((s: any) => <option key={s.id} value={s.id}>{s.styleNo} {s.name !== s.styleNo ? s.name : ""}</option>)}</select></td>
                <td className="w-36 py-1 pr-2"><input className={cell + " w-full"} type="number" step="0.01" min={0} value={l.price} onChange={(e) => setEdit({ ...edit, lines: edit.lines.map((x: any, j: number) => (j === i ? { ...x, price: e.target.value } : x)) })} /></td>
                <td className="w-20 text-right"><button className="text-xs text-red-700" onClick={() => setEdit({ ...edit, lines: edit.lines.filter((_: any, j: number) => j !== i) })}>Remove</button></td>
              </tr>
            ))}
          </tbody></table>
          <div className="mt-3 flex gap-2">
            <Btn kind="plain" onClick={() => setEdit({ ...edit, lines: [...edit.lines, { styleId: "", price: "" }] })} disabled={!edit.customerId}>Add style</Btn>
            <Btn onClick={save} disabled={!edit.name.trim()}>Save</Btn>
            <Btn kind="plain" onClick={() => setEdit(null)}>Cancel</Btn>
          </div>
        </Card>
      )}
      <div className="space-y-3">
        {(lists.data || []).map((l: any) => (
          <Card key={l.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button className="text-left" onClick={() => setOpen(open === l.id ? null : l.id)}>
                <div className="font-semibold">{l.name}</div>
                <div className="text-xs text-gray-500">{l.customerName} · {l.seasonName || "No season"} · {fmtDate(l.validFrom)} to {fmtDate(l.validTo)} · {l.lines.length} styles</div>
              </button>
              <Btn kind="plain" onClick={() => setEdit({ ...l, lines: l.lines.map((x: any) => ({ styleId: x.styleId, price: x.price })) })}>Edit</Btn>
            </div>
            {open === l.id && (
              <div className="mt-3"><Table head={["Style", "Name", "Price"]} empty="No styles on this list.">
                {l.lines.map((x: any) => <tr key={x.id} className="border-t border-gray-100"><td className="p-2 font-medium">{x.styleNo}</td><td className="p-2">{x.styleName}</td><td className="p-2">{fmtMoney(x.price)}</td></tr>)}
              </Table></div>
            )}
          </Card>
        ))}
        {lists.data && lists.data.length === 0 && <p className="text-sm text-gray-500">No price lists yet.</p>}
      </div>
    </div>
  );
}
