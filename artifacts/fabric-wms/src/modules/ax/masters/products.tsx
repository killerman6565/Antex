import { useEffect, useRef, useState } from "react";
import { Btn, Field, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { axApi, fmtNum, send } from "../shared";
import type { Lookups } from "../types";
import { Modal, downloadCsv, parseCsv, useDebounced } from "../reports/kit";
import { Est, useSaver } from "./common";

// Products: 2,554 of them. Search, edit one, set the stopwatch speed, and change many at once from a CSV file (round trip: download, edit in Excel, import).
type P = { code: string; name: string; dept: string; route: string; family: string; widthMm: number | null; packaging: string; pieceWeightGpm: number | null; tapesAcross?: number; runRateMpm: number | null; rateSource: string; boxQty: number | null; minStockM: number | null; maxStockM: number | null; pricePerM: number | null; makeToStock: boolean };
const PAGE = 40; const td = "p-2"; const tdn = "p-2 text-right tabular-nums";
const rateEst = (p: { runRateMpm: number | null; rateSource: string }) => p.runRateMpm !== null && (p.rateSource === "" || p.rateSource === "default");
const SRC: Record<string, string> = { stopwatch: "Stopwatch", measured: "Measured", confirmed: "Confirmed", default: "Default", "": "Default" };

export default function Products({ lk }: { lk: Lookups }) {
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get("q") || ""); const dq = useDebounced(q); const [dept, setDept] = useState(""); const [route, setRoute] = useState(""); const [missing, setMissing] = useState(""); const [page, setPage] = useState(0);
  const [edit, setEdit] = useState<string | null>(null); const [imp, setImp] = useState(false); const [msg, setMsg] = useState("");
  const path = "/products?limit=" + PAGE + "&offset=" + page * PAGE + "&q=" + encodeURIComponent(dq.trim()) + "&dept=" + dept + "&route=" + route + "&missing=" + missing;
  const { data, err, reload } = useLoad<{ rows: P[]; total: number }>(() => axApi(path), [path]);
  useEffect(() => setPage(0), [dq, dept, route, missing]);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;
  const exportAll = async () => {
    setMsg("Preparing the file...");
    try {
      const rows: P[] = []; for (let off = 0; off < 5000; off += 200) { const r = await axApi<{ rows: P[]; total: number }>("/products?limit=200&offset=" + off + "&q=" + encodeURIComponent(dq.trim()) + "&dept=" + dept + "&route=" + route + "&missing=" + missing); rows.push(...r.rows); if (off + 200 >= r.total) break; }
      downloadCsv({ name: "antex-products", head: ["code", "name", "dept", "route", "packaging", "pieceWeightGpm", "boxQty", "pricePerM", "runRateMpm", "widthMm"], rows: rows.map((p) => [p.code, p.name, p.dept, p.route, p.packaging, p.pieceWeightGpm, p.boxQty, p.pricePerM, p.runRateMpm, p.widthMm]) }); setMsg("");
    } catch (e: any) { setMsg(e.message); }
  };
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3">
        <label className="block text-xs font-medium text-gray-500">Search<input className={inputCls + " mt-0.5 !w-64"} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Code, name, width or colour" /></label>
        <label className="block text-xs font-medium text-gray-500">Department<select className={inputCls + " mt-0.5 !w-40"} value={dept} onChange={(e) => setDept(e.target.value)}><option value="">All</option>{lk.departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></label>
        <label className="block text-xs font-medium text-gray-500">Route<select className={inputCls + " mt-0.5 !w-40"} value={route} onChange={(e) => setRoute(e.target.value)}><option value="">All</option>{lk.routes.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</select></label>
        <label className="block text-xs font-medium text-gray-500">Missing<select className={inputCls + " mt-0.5 !w-44"} value={missing} onChange={(e) => setMissing(e.target.value)}><option value="">Nothing</option><option value="rate">No run speed</option><option value="weight">No weight per metre</option></select></label>
        <div className="ml-auto flex gap-2"><Btn kind="plain" type="button" onClick={exportAll}>Download CSV</Btn><Btn kind="plain" type="button" onClick={() => setImp(true)}>Import CSV</Btn></div>
      </div>
      <Notice>{err || msg}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <>
          <Table head={["Product", "Department", "Route", "Packaging", "Weight g/m", "Default m per spool", "Price per m", "Speed m/min per head", ""]} empty="No product matches.">
            {(data?.rows || []).map((p) => (
              <tr key={p.code} className="border-t border-gray-100">
                <td className={td}><div className="font-medium">{p.code}</div><div className="max-w-md text-xs text-gray-500">{p.name}</div></td>
                <td className={td}>{lk.departments.find((d) => d.key === p.dept)?.name || p.dept}</td><td className={td}>{lk.routes.find((r) => r.key === p.route)?.name || p.route}</td><td className={td}>{lk.packaging.find((k) => k.key === p.packaging)?.name || p.packaging}</td>
                <td className={tdn}>{p.pieceWeightGpm ?? ""}</td><td className={tdn}>{p.boxQty ?? ""}</td><td className={tdn}>{p.pricePerM ?? ""}</td>
                <td className={tdn}>{p.runRateMpm ?? ""}{rateEst(p) && <Est />}</td>
                <td className={td}><Btn kind="plain" type="button" onClick={() => setEdit(p.code)} aria-label={"Edit " + p.code}>Edit</Btn></td>
              </tr>
            ))}
          </Table>
          <div className="mt-2 flex items-center justify-between text-sm"><span className="text-gray-500">{data ? fmtNum(data.total) + " product" + (data.total === 1 ? "" : "s") + ", page " + (page + 1) + " of " + pages : ""}</span>
            <span className="flex gap-2"><Btn kind="plain" type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Btn><Btn kind="plain" type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</Btn></span></div>
        </>
      )}
      {edit && <EditProduct code={edit} lk={lk} onClose={() => setEdit(null)} onSaved={reload} />}
      {imp && <ImportCsv onClose={() => setImp(false)} onDone={reload} />}
    </div>
  );
}

// ---------------------------------------------------------------- one product
function EditProduct({ code, lk, onClose, onSaved }: { code: string; lk: Lookups; onClose: () => void; onSaved: () => void }) {
  const { data, err } = useLoad<P & { measured: { runs: number; metres: number; ratePerHead: number | null }; bom: { code: string; name: string; kgPer100m: number }[] }>(() => axApi("/products/" + encodeURIComponent(code)), [code]);
  const [f, setF] = useState<Record<string, string>>({}); const [sw, setSw] = useState(""); const s = useSaver(); const loaded = useRef(false);
  useEffect(() => {
    if (!data || loaded.current) return; loaded.current = true;
    setF({ name: data.name, dept: data.dept, route: data.route, packaging: data.packaging, widthMm: str(data.widthMm), pieceWeightGpm: str(data.pieceWeightGpm), tapesAcross: str(data.tapesAcross ?? 1), boxQty: str(data.boxQty), pricePerM: str(data.pricePerM), runRateMpm: str(data.runRateMpm), minStockM: str(data.minStockM), maxStockM: str(data.maxStockM) });
  }, [data]);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const NUM = ["widthMm", "tapesAcross", "pieceWeightGpm", "boxQty", "pricePerM", "runRateMpm", "minStockM", "maxStockM"];
  const save = () => s.run(async () => {
    const body: Record<string, unknown> = { name: f.name.trim(), dept: f.dept, route: f.route, packaging: f.packaging };
    if (!body.name) throw new Error("The description cannot be empty.");
    for (const k of NUM) { const v = f[k].trim(); if (v === "") { body[k] = null; continue; } const n = Number(v.replace(",", ".")); if (!Number.isFinite(n) || n < 0) throw new Error("Check the number in " + LABEL[k] + "."); body[k] = n; }
    if (Number(f.runRateMpm) !== data!.runRateMpm) body.rateSource = "confirmed";
    await axApi("/products/" + encodeURIComponent(code), send("PUT", body)); onSaved(); onClose();
  });
  const stopwatch = (rate: number) => s.run(async () => { if (!(rate > 0)) throw new Error("Enter a speed above zero."); await axApi("/products/" + encodeURIComponent(code) + "/rate", send("POST", { ratePerHead: Math.round(rate * 100) / 100 })); onSaved(); onClose(); });
  const confirmRate = () => s.run(async () => { await axApi("/products/" + encodeURIComponent(code), send("PUT", { rateSource: "confirmed" })); onSaved(); onClose(); });
  const secs = Number(sw.replace(",", "."));
  return (
    <Modal title={"Edit " + code} onClose={onClose} wide>
      <Notice>{err || s.err}</Notice>
      {!data ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Description" className="sm:col-span-2"><input className={inputCls} value={f.name || ""} onChange={set("name")} /></Field>
            <Field label="Department"><select className={inputCls} value={f.dept || ""} onChange={set("dept")}><option value="">None</option>{lk.departments.map((d) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></Field>
            <Field label="Route"><select className={inputCls} value={f.route || ""} onChange={set("route")}>{lk.routes.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</select></Field>
            <Field label="Packaging"><select className={inputCls} value={f.packaging || ""} onChange={set("packaging")}>{lk.packaging.map((k) => <option key={k.key} value={k.key}>{k.name}</option>)}</select></Field>
            <Field label="Width (mm)"><input className={inputCls} inputMode="decimal" value={f.widthMm || ""} onChange={set("widthMm")} /></Field>
            <Field label="Piece weight (g per metre)"><input className={inputCls} inputMode="decimal" value={f.pieceWeightGpm || ""} onChange={set("pieceWeightGpm")} /></Field>
            <Field label="Tapes across one machine (leave at 1 if it makes one)"><input className={inputCls} inputMode="numeric" value={f.tapesAcross || ""} onChange={set("tapesAcross")} /></Field>
            <Field label="Default metres per spool"><input className={inputCls} inputMode="decimal" value={f.boxQty || ""} onChange={set("boxQty")} /></Field>
            <Field label="Price per metre (R)"><input className={inputCls} inputMode="decimal" value={f.pricePerM || ""} onChange={set("pricePerM")} /></Field>
            <Field label={"Speed (m/min per head)" + (rateEst(data) ? " est." : "")}><input className={inputCls} inputMode="decimal" value={f.runRateMpm || ""} onChange={set("runRateMpm")} /></Field>
            <Field label="Minimum finished stock (m)"><input className={inputCls} inputMode="decimal" value={f.minStockM || ""} onChange={set("minStockM")} /></Field>
            <Field label="Maximum finished stock (m)"><input className={inputCls} inputMode="decimal" value={f.maxStockM || ""} onChange={set("maxStockM")} /></Field>
          </div>
          <div className="mt-4 rounded border border-gray-200 bg-gray-50 p-3 text-sm">
            <div className="mb-1 font-medium">Speed</div>
            {data.measured.ratePerHead && data.measured.ratePerHead >= 200 && <p className="text-amber-800">The measured speed looks wrong (a run with almost no recorded time), so it cannot be used. Check the run times.</p>}
            <p className="text-gray-600">Source: {SRC[data.rateSource] ?? data.rateSource}{rateEst(data) ? <Est /> : null}. {data.measured.runs ? "Measured from " + data.measured.runs + " finished run" + (data.measured.runs === 1 ? "" : "s") + ": " + (data.measured.ratePerHead ?? "no run time") + " m/min per head over " + fmtNum(data.measured.metres) + " m." : "No finished run has been measured yet."}</p>
            <div className="mt-2 flex flex-wrap items-end gap-2">
              {rateEst(data) && <Btn kind="plain" type="button" disabled={s.busy} onClick={confirmRate}>Confirm this speed</Btn>}
              {data.measured.ratePerHead && data.measured.ratePerHead < 200 ? <Btn kind="plain" type="button" disabled={s.busy} onClick={() => stopwatch(data.measured.ratePerHead as number)}>Use the measured {data.measured.ratePerHead}</Btn> : null}
              <Field label="Stopwatch: seconds for 10 metres, one head" className="w-64"><input className={inputCls} inputMode="decimal" value={sw} onChange={(e) => setSw(e.target.value)} /></Field>
              <Btn kind="plain" type="button" disabled={s.busy || !(secs > 0)} onClick={() => stopwatch(600 / secs)}>{secs > 0 ? "Use " + Math.round((600 / secs) * 100) / 100 + " m/min" : "Use stopwatch speed"}</Btn>
            </div>
          </div>
          {data.bom.length > 0 && <p className="mt-3 text-xs text-gray-500">Raw material: {data.bom.map((b) => b.name + " (" + b.kgPer100m + " kg per 100 m)").join("; ")}.</p>}
          <div className="mt-4 flex justify-end gap-2"><Btn kind="plain" type="button" onClick={onClose}>Cancel</Btn><Btn type="button" disabled={s.busy} onClick={save}>{s.busy ? "Saving..." : "Save"}</Btn></div>
        </>
      )}
    </Modal>
  );
}
const str = (n: number | null) => (n === null || n === undefined ? "" : String(n));
const LABEL: Record<string, string> = { tapesAcross: "tapes across", widthMm: "width", pieceWeightGpm: "piece weight", boxQty: "default metres per spool", pricePerM: "price per metre", runRateMpm: "speed", minStockM: "minimum stock", maxStockM: "maximum stock" };

// ---------------------------------------------------------------- import from CSV through the bulk endpoint
// Columns: code, then any of the fields below. Empty cells are left alone. Products that share a value in a column go in one bulk call; the rest are saved one by one.
const IMPORTABLE: Record<string, { numeric: boolean; label: string }> = { dept: { numeric: false, label: "department" }, route: { numeric: false, label: "route" }, packaging: { numeric: false, label: "packaging" }, pieceWeightGpm: { numeric: true, label: "weight g/m" }, boxQty: { numeric: true, label: "default metres per spool" }, pricePerM: { numeric: true, label: "price per metre" }, runRateMpm: { numeric: true, label: "speed" }, widthMm: { numeric: true, label: "width" }, minStockM: { numeric: true, label: "minimum stock" }, maxStockM: { numeric: true, label: "maximum stock" } };
function ImportCsv({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<Record<string, string>[]>([]); const [ignored, setIgnored] = useState<string[]>([]); const [errs, setErrs] = useState<string[]>([]); const [file, setFile] = useState(""); const [prog, setProg] = useState(""); const [done, setDone] = useState(false); const s = useSaver();
  const read = async (f: File | undefined) => {
    if (!f) return; setFile(f.name); setDone(false); setErrs([]);
    const all = parseCsv(await f.text()); const head = (all[0] || []).map((h) => h.trim());
    const ci = head.indexOf("code"); if (ci < 0) { setRows([]); setErrs(["The first row must have a column called code."]); return; }
    const fields = head.filter((h) => IMPORTABLE[h]); setIgnored(head.filter((h) => h && h !== "code" && !IMPORTABLE[h]));
    const e: string[] = []; const out: Record<string, string>[] = [];
    all.slice(1).forEach((r, i) => { const code = (r[ci] || "").trim(); if (!code) return; const o: Record<string, string> = { code };
      for (const k of fields) { const v = (r[head.indexOf(k)] || "").trim(); if (v === "") continue; if (IMPORTABLE[k].numeric && !(Number(v.replace(",", ".")) >= 0)) { e.push("Row " + (i + 2) + " (" + code + "): " + IMPORTABLE[k].label + " \"" + v + "\" is not a number."); continue; } o[k] = v.replace(",", "."); }
      if (Object.keys(o).length > 1) out.push(o); });
    setErrs(e.slice(0, 15)); setRows(e.length ? [] : out);
    if (!e.length && !out.length) setErrs(["No row has anything to change."]);
  };
  const apply = () => s.run(async () => {
    const jobs: { field: string; value: string; codes: string[] }[] = []; const singles = new Map<string, Record<string, unknown>>();
    for (const k of Object.keys(IMPORTABLE)) {
      const by = new Map<string, string[]>(); for (const r of rows) if (r[k] !== undefined) by.set(r[k], [...(by.get(r[k]) || []), r.code]);
      for (const [v, codes] of by) { if (codes.length > 1) jobs.push({ field: k, value: v, codes }); else singles.set(codes[0], { ...(singles.get(codes[0]) || {}), [k]: IMPORTABLE[k].numeric ? Number(v) : v }); }
    }
    let n = 0; const total = jobs.length + singles.size;
    for (const j of jobs) { setProg("Saving " + ++n + " of " + total + "..."); await axApi("/products/bulk", send("POST", { codes: j.codes, field: j.field, value: IMPORTABLE[j.field].numeric ? Number(j.value) : j.value })); }
    for (const [code, body] of singles) { setProg("Saving " + ++n + " of " + total + "..."); await axApi("/products/" + encodeURIComponent(code), send("PUT", { ...body, ..."runRateMpm" in body ? { rateSource: "confirmed" } : {} })); }
    setProg(""); setDone(true); onDone();
  });
  return (
    <Modal title="Import products from a CSV file" onClose={onClose} wide>
      <p className="text-sm text-gray-600">Use Download CSV first, change the values in Excel, save as CSV and choose the file here. The first column must be <strong>code</strong>. Columns that can change: {Object.keys(IMPORTABLE).join(", ")}. An empty cell leaves that value as it is.</p>
      <input type="file" accept=".csv,text/csv" aria-label="CSV file" className="mt-3 block text-sm" onChange={(e) => read(e.target.files?.[0])} />
      <Notice>{s.err}</Notice>
      {errs.length > 0 && <div className="mt-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{errs.map((x) => <div key={x}>{x}</div>)}</div>}
      {file && rows.length > 0 && !done && <p className="mt-3 text-sm">{rows.length} product{rows.length === 1 ? "" : "s"} will change in {file}.{ignored.length ? " Ignored columns: " + ignored.join(", ") + "." : ""} Products that do not exist are skipped by the server without a warning.</p>}
      {prog && <p className="mt-2 text-sm text-gray-600" role="status">{prog}</p>}
      {done && <Notice kind="ok">Done. {rows.length} products were sent to be saved.</Notice>}
      <div className="mt-4 flex justify-end gap-2"><Btn kind="plain" type="button" onClick={onClose}>{done ? "Close" : "Cancel"}</Btn>{!done && <Btn type="button" disabled={!rows.length || s.busy} onClick={apply}>{s.busy ? "Saving..." : "Apply changes"}</Btn>}</div>
    </Modal>
  );
}
