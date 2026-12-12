import { useState } from "react";
import { useLocation } from "wouter";
import { plmApi, salesApi, send } from "@/lib/erpApi";
import { PageHead, Btn, Card, Notice, Field, inputCls, Table, Badge, useLoad, STATUS_LABEL } from "@/components/erp";

const STATUSES = ["development", "sampling", "fit_approved", "sealed", "adopted", "dropped"];

export default function StylesList() {
  const [, navigate] = useLocation();
  const [q, setQ] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [status, setStatus] = useState("");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ styleNo: "", name: "", customerId: "" });
  const [msg, setMsg] = useState("");

  const customers = useLoad(() => salesApi("/customers"));
  const styles = useLoad(
    () => plmApi("/styles?" + new URLSearchParams({ q, customerId, status }).toString()),
    [q, customerId, status],
  );

  const create = async () => {
    setMsg("");
    try {
      const s = await plmApi("/styles", send("POST", form));
      navigate("/s/" + s.id);
    } catch (e: any) { setMsg(e.message); }
  };

  const rows = styles.data || [];
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Styles" sub="Every style we make: its colours, sizes, bill of materials, measurements and samples.">
        <Btn onClick={() => setAdding(!adding)}>{adding ? "Close" : "New style"}</Btn>
      </PageHead>
      <Notice>{styles.err || msg}</Notice>

      {adding && (
        <Card title="New style" className="mb-4">
          <div className="grid gap-3 md:grid-cols-4">
            <Field label="Style number"><input className={inputCls} value={form.styleNo} onChange={(e) => setForm({ ...form, styleNo: e.target.value })} /></Field>
            <Field label="Name"><input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Customer">
              <select className={inputCls} value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}>
                <option value="">Choose a customer</option>
                {(customers.data || []).filter((c: any) => c.active).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <div className="flex items-end"><Btn onClick={create} disabled={!form.styleNo.trim() || !form.customerId}>Create style</Btn></div>
          </div>
        </Card>
      )}

      <div className="mb-3 grid gap-3 md:grid-cols-4">
        <Field label="Search"><input className={inputCls} placeholder="Style number or name" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <Field label="Customer">
          <select className={inputCls} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            <option value="">All customers</option>
            {(customers.data || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Status">
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </Field>
      </div>

      {styles.data === null && !styles.err && <div className="text-sm text-gray-500">Loading</div>}
      {styles.data && (
        <Table head={["Style", "Name", "Customer", "Season", "Category", "Status", "SMV", "Colours", "Jobs"]} empty="No styles match.">
          {rows.map((s: any) => (
            <tr key={s.id} className="cursor-pointer border-t border-gray-100 hover:bg-gray-50" onClick={() => navigate("/s/" + s.id)}>
              <td className="p-2 font-medium">{s.styleNo}</td>
              <td className="p-2">{s.name}</td>
              <td className="p-2">{s.customer.name}</td>
              <td className="p-2">{s.seasonName}</td>
              <td className="p-2">{s.categoryName}</td>
              <td className="p-2"><Badge value={s.status} /></td>
              <td className="p-2">{s.smv ?? ""}</td>
              <td className="p-2">{s.colourways}</td>
              <td className="p-2">{s.jobs}</td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
