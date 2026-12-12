import { useState } from "react";
import { plmApi, salesApi, send } from "@/lib/erpApi";
import { PageHead, Btn, Card, Notice, Field, inputCls, Table, useLoad } from "@/components/erp";

// How many options we planned for a customer and season, against how many styles were adopted or sealed.
export default function RangePlan() {
  const plans = useLoad(() => plmApi("/range-plans"));
  const org = useLoad(() => plmApi("/organisation"));
  const customers = useLoad(() => salesApi("/customers"));
  const [form, setForm] = useState({ customerId: "", seasonId: "", categoryId: "", plannedOptions: "6" });
  const [msg, setMsg] = useState("");

  const add = async () => {
    setMsg("");
    try { await plmApi("/range-plans", send("POST", { ...form, plannedOptions: Number(form.plannedOptions) })); plans.reload(); }
    catch (e: any) { setMsg(e.message); }
  };

  return (
    <div className="p-4 md:p-6">
      <PageHead title="Range plan" sub="Options planned for each customer and season, against styles adopted." />
      <Notice>{plans.err || msg}</Notice>
      <Card title="Add a line" className="mb-4">
        <div className="grid gap-3 md:grid-cols-5">
          <Field label="Customer">
            <select className={inputCls} value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}>
              <option value="">Choose</option>
              {(customers.data || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Season">
            <select className={inputCls} value={form.seasonId} onChange={(e) => setForm({ ...form, seasonId: e.target.value })}>
              <option value="">Choose</option>
              {(org.data?.seasons || []).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Category (optional)">
            <select className={inputCls} value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
              <option value="">All categories</option>
              {(org.data?.categories || []).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Options planned"><input className={inputCls} type="number" min={0} value={form.plannedOptions} onChange={(e) => setForm({ ...form, plannedOptions: e.target.value })} /></Field>
          <div className="flex items-end"><Btn onClick={add} disabled={!form.customerId || !form.seasonId}>Add</Btn></div>
        </div>
      </Card>
      <Table head={["Customer", "Season", "Category", "Planned", "Adopted", "Adoption"]} empty="No range plan yet.">
        {(plans.data || []).map((p: any) => (
          <tr key={p.id} className="border-t border-gray-100">
            <td className="p-2">{p.customer_name}</td>
            <td className="p-2">{p.season_name}</td>
            <td className="p-2">{p.category_name || "All"}</td>
            <td className="p-2">{p.planned_options}</td>
            <td className="p-2">{p.adopted}</td>
            <td className="p-2">{p.planned_options ? Math.round((p.adopted / p.planned_options) * 100) + "%" : ""}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
