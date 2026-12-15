import { useState } from "react";
import { Btn, Card, Field, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { axApi, fmtDateTime } from "../shared";

type Page = { rows: { id: number; at: string; kind: string; who: string; text: string; orderNo: string | null; jobNo: string | null }[]; more: boolean; page: number; kinds: string[] };

/** History read-back: who did what, filtered by order, job, person or kind, 50 to a page. Mount it in Settings, Admin (administrators only). */
export function AuditCard() {
  const [f, setF] = useState({ order: "", job: "", person: "", kind: "" }); const [applied, setApplied] = useState(f); const [page, setPage] = useState(0);
  const qs = Object.entries(applied).filter(([, v]) => v).map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&") + "&page=" + page;
  const { data, err } = useLoad<Page>(() => axApi("/admin/audit?" + qs), [qs]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Card title="History">
      <form className="grid grid-cols-2 gap-2 md:grid-cols-5" onSubmit={(e) => { e.preventDefault(); setPage(0); setApplied(f); }}>
        <Field label="Order or PO"><input className={inputCls} value={f.order} onChange={set("order")} /></Field>
        <Field label="Job"><input className={inputCls} value={f.job} onChange={set("job")} /></Field>
        <Field label="Person"><input className={inputCls} value={f.person} onChange={set("person")} /></Field>
        <Field label="Kind"><select className={inputCls} value={f.kind} onChange={set("kind")}><option value="">Any</option>{(data?.kinds || []).map((k) => <option key={k} value={k}>{k}</option>)}</select></Field>
        <div className="flex items-end"><Btn type="submit">Search</Btn></div>
      </form>
      {err && <Notice>{err}</Notice>}
      {!data ? <p className="mt-3 text-sm text-gray-600" role="status">Loading...</p> : (
        <div className="mt-3">
          <Table head={["When", "Who", "Kind", "What", "Order", "Job"]} empty="Nothing matches.">
            {data.rows.map((r) => <tr key={r.id}><td>{fmtDateTime(r.at)}</td><td>{r.who}</td><td>{r.kind}</td><td>{r.text}</td><td>{r.orderNo}</td><td>{r.jobNo}</td></tr>)}
          </Table>
          <div className="mt-2 flex items-center gap-2 text-sm"><Btn kind="plain" disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Btn><span>Page {page + 1}</span><Btn kind="plain" disabled={!data.more} onClick={() => setPage(page + 1)}>Older</Btn></div>
        </div>
      )}
    </Card>
  );
}
