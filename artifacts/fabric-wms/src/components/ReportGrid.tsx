import { useEffect, useMemo, useState } from "react";
import { JobLink } from "@/components/JobLink";
import { reportsApi, send } from "@/lib/erpApi";
import { Notice, Btn, inputCls, fmtMoney, fmtDate } from "@/components/erp";

// One grid for every report: a search box and the report's own filters, sort by clicking a heading, group by any column with subtotals, a column chooser, paging, CSV, and saved views
// (private or shared). The same component shows every list in the system that is a report, so they all behave alike.
type Col = { key: string; label: string; type?: string; sum?: boolean };
type State = { filters: Record<string, string>; q: string; sort: { key: string; dir: "asc" | "desc" } | null; groupBy: string; hidden: string[]; pageSize: number };
const fmt = (c: Col, v: any) => {
  if (v === null || v === undefined || v === "") return "";
  if (c.type === "money") return fmtMoney(Number(v));
  if (c.type === "pct") return Number(v) + "%";
  if (c.type === "number") return Number(v).toLocaleString("en-ZA", { maximumFractionDigits: 3 });
  if (c.type === "date") return fmtDate(String(v)) || String(v);
  return String(v);
};
const align = (c: Col) => (c.type && c.type !== "text" && c.type !== "date" ? "text-right tabular-nums" : "");

export function ReportGrid({ reportKey, initial }: { reportKey: string; initial?: Partial<State> }) {
  const [meta, setMeta] = useState<any>(null); const [err, setErr] = useState("");
  const blank: State = { filters: {}, q: "", sort: null, groupBy: "", hidden: [], pageSize: 100 };
  const [st, setSt] = useState<State>({ ...blank, ...(initial || {}) });
  const [page, setPage] = useState(1); const [data, setData] = useState<any>(null); const [busy, setBusy] = useState(false);
  const [views, setViews] = useState<any[]>([]); const [viewName, setViewName] = useState(""); const [shared, setShared] = useState(false); const [ok, setOk] = useState("");
  useEffect(() => { reportsApi<any[]>("/").then((c) => { const m = c.find((x) => x.key === reportKey); setMeta(m || null); if (!m) setErr("No such report."); }).catch((e) => setErr(e.message)); }, [reportKey]);
  const loadViews = () => reportsApi<any[]>("/views?key=" + reportKey + "&owner=Demo%20user").then(setViews).catch(() => undefined);
  useEffect(() => { loadViews(); /* eslint-disable-next-line */ }, [reportKey]);
  const body = useMemo(() => ({ filters: st.filters, q: st.q, sort: st.sort || undefined, groupBy: st.groupBy || undefined, page, pageSize: st.pageSize }), [st, page]);
  useEffect(() => {
    if (!meta) return;
    let live = true; setBusy(true);
    const t = setTimeout(() => { reportsApi<any>("/" + reportKey + "/run", send("POST", body)).then((d) => { if (live) { setData(d); setErr(""); } }).catch((e) => { if (live) setErr(e.message); }).finally(() => { if (live) setBusy(false); }); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [meta, body, reportKey]);
  if (!meta) return <div className="p-4 text-sm">{err || "Loading..."}</div>;
  const cols: Col[] = meta.columns.filter((c: Col) => !st.hidden.includes(c.key));
  const sortBy = (k: string) => { const cur = st.sort || meta.defaultSort; setPage(1); setSt({ ...st, sort: { key: k, dir: cur && cur.key === k && cur.dir === "asc" ? "desc" : "asc" } }); };
  const cur = st.sort || meta.defaultSort;
  const csvHref = "/api/reports/" + reportKey + "/csv?state=" + encodeURIComponent(JSON.stringify({ filters: st.filters, q: st.q, sort: st.sort || undefined, groupBy: st.groupBy || undefined }));
  const saveView = async () => { setErr(""); setOk(""); try { await reportsApi("/views", send("POST", { key: reportKey, name: viewName, shared, state: st })); setViewName(""); setOk("View saved."); loadViews(); } catch (e: any) { setErr(e.message); } };
  const applyView = (id: string) => { const v = views.find((x) => String(x.id) === id); if (v) { setSt({ ...blank, ...v.state }); setPage(1); } };
  const delView = async (id: string) => { await reportsApi("/views/" + id, send("DELETE")).catch(() => undefined); loadViews(); };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const rows: any[] = data ? data.rows : [];
  // with grouping the rows come back grouped together, so a heading row with the subtotals is drawn at each change of group
  const out: any[] = [];
  if (data && data.groups) { let last: string | null = null; for (const r of rows) { const g = String(r[st.groupBy] ?? ""); if (g !== last) { const grp = data.groups.find((x: any) => x.value === g); out.push({ __group: true, value: g, grp }); last = g; } out.push(r); } } else out.push(...rows);
  return (
    <div>
      <Notice>{err}</Notice><Notice kind="ok">{ok}</Notice>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <input aria-label="Search" placeholder="Search this report" className={inputCls + " !w-56"} value={st.q} onChange={(e) => { setPage(1); setSt({ ...st, q: e.target.value }); }} />
        {meta.filters.map((f: any) => f.type === "select"
          ? <select key={f.key} aria-label={f.label} className={inputCls + " !w-40"} value={st.filters[f.key] || ""} onChange={(e) => { setPage(1); setSt({ ...st, filters: { ...st.filters, [f.key]: e.target.value } }); }}><option value="">{f.label}: any</option>{(f.options || []).map((o: string) => <option key={o} value={o}>{o.replace("_", " ")}</option>)}</select>
          : <label key={f.key} className="text-xs text-gray-600">{f.label}<input aria-label={f.label} type={f.type === "date" ? "date" : "text"} className={inputCls + " !w-36"} value={st.filters[f.key] || ""} onChange={(e) => { setPage(1); setSt({ ...st, filters: { ...st.filters, [f.key]: e.target.value } }); }} /></label>)}
        <label className="text-xs text-gray-600">Group by<select aria-label="Group by" className={inputCls + " !w-40"} value={st.groupBy} onChange={(e) => { setPage(1); setSt({ ...st, groupBy: e.target.value }); }}><option value="">No grouping</option>{meta.columns.filter((c: Col) => !c.type || c.type === "text").map((c: Col) => <option key={c.key} value={c.key}>{c.label}</option>)}</select></label>
        <details className="relative"><summary className="cursor-pointer rounded border border-gray-300 bg-white px-3 py-1.5 text-sm">Columns</summary>
          <div className="absolute z-10 mt-1 max-h-72 w-56 overflow-auto rounded border border-gray-200 bg-white p-2 text-sm shadow">{meta.columns.map((c: Col) => <label key={c.key} className="flex items-center gap-2 py-0.5"><input type="checkbox" checked={!st.hidden.includes(c.key)} onChange={() => setSt({ ...st, hidden: st.hidden.includes(c.key) ? st.hidden.filter((k) => k !== c.key) : [...st.hidden, c.key] })} />{c.label}</label>)}</div></details>
        <Btn kind="plain" onClick={() => { setSt(blank); setPage(1); }}>Reset</Btn>
        <a className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium" data-testid="csv-link" href={csvHref}>Download CSV</a>
      </div>
      <div className="mb-3 flex flex-wrap items-end gap-2 text-sm">
        <select aria-label="Saved views" className={inputCls + " !w-56"} value="" onChange={(e) => applyView(e.target.value)}><option value="">Saved views ({views.length})</option>{views.map((v) => <option key={v.id} value={v.id}>{v.name}{v.shared ? " (shared)" : ""}</option>)}</select>
        {views.length > 0 && <select aria-label="Delete a view" className={inputCls + " !w-40"} value="" onChange={(e) => e.target.value && delView(e.target.value)}><option value="">Delete a view</option>{views.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>}
        <input aria-label="View name" placeholder="Name this view" className={inputCls + " !w-44"} value={viewName} onChange={(e) => setViewName(e.target.value)} />
        <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />Share</label>
        <Btn kind="plain" onClick={saveView} disabled={!viewName}>Save the view</Btn>
        <span className="ml-auto text-xs text-gray-500" data-testid="grid-count">{busy ? "Loading..." : data ? data.total + " rows" : ""}</span>
      </div>
      <div className="overflow-x-auto rounded border border-gray-200 bg-white">
        <table className="w-full text-sm" data-testid="report-table">
          <thead className="bg-gray-50 text-left text-xs  text-gray-500"><tr>{cols.map((c) => <th key={c.key} className={"cursor-pointer whitespace-nowrap p-2 " + align(c)} onClick={() => sortBy(c.key)} data-testid={"th-" + c.key}>{c.label}{cur && cur.key === c.key ? (cur.dir === "asc" ? " ▲" : " ▼") : ""}</th>)}</tr></thead>
          <tbody>
            {out.map((r, i) => r.__group
              ? <tr key={"g" + i} className="border-t border-gray-300 bg-gray-100 font-semibold" data-testid="group-row"><td className="p-2" colSpan={1}>{r.value || "(blank)"} · {r.grp ? r.grp.count : ""}</td>{cols.slice(1).map((c) => <td key={c.key} className={"p-2 " + align(c)}>{c.sum && r.grp && r.grp.sums[c.key] !== undefined ? fmt(c, r.grp.sums[c.key]) : ""}</td>)}</tr>
              : <tr key={i} className="border-t border-gray-100" data-testid="report-row">{cols.map((c) => <td key={c.key} className={"whitespace-nowrap p-2 " + align(c)}>{/^(job|jobNo|orderNo|order)$/i.test(c.key) && r[c.key] ? <JobLink id={r.orderId} no={String(r[c.key])} /> : fmt(c, r[c.key])}</td>)}</tr>)}
            {data && data.total === 0 && <tr><td className="p-3 text-gray-500" colSpan={cols.length}>Nothing matches.</td></tr>}
            {data && data.total > 0 && Object.keys(data.totals).length > 0 && <tr className="border-t-2 border-gray-300 bg-gray-50 font-semibold" data-testid="totals-row">{cols.map((c, i) => <td key={c.key} className={"p-2 " + align(c)}>{i === 0 && !c.sum ? "Total, all " + data.total + " rows" : c.sum && data.totals[c.key] !== undefined ? fmt(c, data.totals[c.key]) : ""}</td>)}</tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 && <div className="mt-2 flex items-center gap-2 text-sm"><Btn kind="plain" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Btn><span>Page {page} of {pages}</span><Btn kind="plain" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Btn></div>}
    </div>
  );
}
