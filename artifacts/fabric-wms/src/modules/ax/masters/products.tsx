import { Link } from "wouter";
import { pieceLenFromText } from "@workspace/production-calc/antex";
import { useEffect, useRef, useState } from "react";
import { Btn, Field, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { axApi, fmtNum, send } from "../shared";
import type { Lookups } from "../types";
import { Modal, downloadCsv, useDebounced } from "../reports/kit";
import { PasteModal } from "./paste";
import { SageModal } from "./sage";
import { Est, useSaver } from "./common";

// Products: 2,554 of them. Search, edit one, set the stopwatch speed, and change many at once from a CSV file (round trip: download, edit in Excel, import).
type P = { code: string; name: string; dept: string; route: string; family: string; widthMm: number | null; packaging: string; pieceWeightGpm: number | null; tapesAcross?: number; unit?: string; pieceLenCm?: number | null; madeFrom?: string; madeFromPerM?: number; madeFromSuggestion?: string; runRateMpm: number | null; rateSource: string; boxQty: number | null; minStockM: number | null; maxStockM: number | null; pricePerM: number | null; makeToStock: boolean };
const PAGE = 40; const td = "p-2"; const tdn = "p-2 text-right tabular-nums";
const rateEst = (p: { runRateMpm: number | null; rateSource: string }) => p.runRateMpm !== null && (p.rateSource === "" || p.rateSource === "default");
const SRC: Record<string, string> = { stopwatch: "Stopwatch", measured: "Measured", confirmed: "Confirmed", default: "Default", "": "Default" };

export default function Products({ lk }: { lk: Lookups }) {
  const [seen, setSeen] = useState(0); const suggest = useLoad<{ code: string; lenCm: number }[]>(() => axApi("/products/piece-suggestions"), [seen]);
  const cords = useLoad<{ code: string; from: string }[]>(() => axApi("/products/made-from-suggestions"), [seen]);
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get("q") || ""); const dq = useDebounced(q); const [dept, setDept] = useState(""); const [route, setRoute] = useState(""); const [missing, setMissing] = useState(""); const [page, setPage] = useState(0);
  const [edit, setEdit] = useState<string | null>(null); const [imp, setImp] = useState<boolean | string>(false); const [msg, setMsg] = useState(""); const [sage, setSage] = useState(false);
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
        <div className="ml-auto flex gap-2"><Btn kind="plain" type="button" onClick={exportAll}>Download CSV</Btn><Btn kind="plain" type="button" onClick={() => setImp(true)}>Paste from Excel</Btn><Btn kind="plain" type="button" onClick={() => setSage(true)}>Match Sage codes</Btn></div>
      </div>
      {cords.data?.length ? <p className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">{cords.data.length} {cords.data.length === 1 ? "product looks" : "products look"} like a length of cord on the list (for example {cords.data[0].code} from {cords.data[0].from}). Linked ones raise the cord job when they are ordered.
        <Btn kind="plain" type="button" className="min-h-[40px]" onClick={() => setImp("code\tmade from\n" + cords.data!.map((p) => p.code + "\t" + p.from).join("\n"))}>Look at them</Btn></p> : null}
      {suggest.data?.length ? <p className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">{suggest.data.length} product{suggest.data.length === 1 ? " carries" : "s carry"} a cut length in the code (for example {suggest.data[0].code}) and may be sold by the piece.
        <Btn kind="plain" type="button" className="min-h-[40px]" onClick={() => setImp("code\tpiece length\tsold by\n" + suggest.data!.map((p) => p.code + "\t" + p.lenCm + "\tpiece").join("\n"))}>Look at them</Btn></p> : null}
      <Notice>{err || msg}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <>
          <Table head={["Product", "Department", "Route", "Packaging", "Weight g/m", "Default m per spool", "Price per m", "Speed m/min per head", ""]} empty="No product matches.">
            {(data?.rows || []).map((p) => (
              <tr key={p.code} className="border-t border-gray-100">
                <td className={td}><div className="font-medium">{p.code}</div><div className="max-w-md text-xs text-gray-500">{p.name}</div></td>
                <td className={td}>{lk.departments.find((d) => d.key === p.dept)?.name || p.dept}</td><td className={td}>{lk.routes.find((r) => r.key === p.route)?.name || p.route}</td><td className={td}>{lk.packaging.find((k) => k.key === p.packaging)?.name || p.packaging}</td>
                <td className={tdn}>{p.pieceWeightGpm ?? ""}</td><td className={tdn}>{p.boxQty ?? ""}</td><td className={tdn}>{p.pricePerM ?? ""}{p.pricePerM !== null && p.unit === "each" ? " a piece" : ""}</td>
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
      {imp && <PasteModal initial={imp === true ? "" : imp} onClose={() => setImp(false)} onDone={() => { reload(); setSeen((n) => n + 1); }} />}
      {sage && <SageModal kind="products" onClose={() => setSage(false)} onDone={() => { reload(); setSeen((n) => n + 1); }} />}
    </div>
  );
}

// ---------------------------------------------------------------- one product
function EditProduct({ code, lk, onClose, onSaved }: { code: string; lk: Lookups; onClose: () => void; onSaved: () => void }) {
  const { data, err } = useLoad<P & { measured: { runs: number; metres: number; ratePerHead: number | null }; bom: { code: string; name: string; kgPer100m: number }[] }>(() => axApi("/products/" + encodeURIComponent(code)), [code]);
  const [f, setF] = useState<Record<string, string>>({}); const [sw, setSw] = useState(""); const s = useSaver(); const loaded = useRef(false);
  useEffect(() => {
    if (!data || loaded.current) return; loaded.current = true;
    setF({ name: data.name, dept: data.dept, route: data.route, packaging: data.packaging, widthMm: str(data.widthMm), pieceWeightGpm: str(data.pieceWeightGpm), tapesAcross: str(data.tapesAcross ?? 1), boxQty: str(data.boxQty), pricePerM: str(data.pricePerM), runRateMpm: str(data.runRateMpm), minStockM: str(data.minStockM), maxStockM: str(data.maxStockM), unit: data.unit === "each" ? "each" : "m", pieceLenCm: str(data.pieceLenCm), madeFrom: data.madeFrom || "", sageCode: (data as { sageCode?: string }).sageCode || "", cordQty: str(data.unit === "each" && data.pieceLenCm ? Math.round((data.madeFromPerM ?? 1) * data.pieceLenCm * 10) / 10 : data.madeFromPerM ?? 1) });
  }, [data]);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const fromCode = pieceLenFromText(code) ?? pieceLenFromText(f.name || "");
  const NUM = ["pieceLenCm", "widthMm", "tapesAcross", "pieceWeightGpm", "boxQty", "pricePerM", "runRateMpm", "minStockM", "maxStockM"];
  const save = () => s.run(async () => {
    const body: Record<string, unknown> = { name: f.name.trim(), dept: f.dept, route: f.route, packaging: f.packaging, unit: f.unit, madeFrom: (f.madeFrom || "").trim(), sageCode: (f.sageCode || "").trim() };
    // cord is typed per piece for something sold by the piece, and kept as metres of cord for each metre
    const typed = (v: string | undefined) => Number(String(v || "").replace(",", ".")), cordQty = typed(f.cordQty), len = typed(f.pieceLenCm);
    if ((f.madeFrom || "").trim() && cordQty > 0) body.madeFromPerM = f.unit === "each" && len > 0 ? Math.round((cordQty / len) * 10000) / 10000 : cordQty;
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
            <Field label="Sold by"><select className={inputCls} value={f.unit || "m"} onChange={set("unit")}><option value="m">The metre</option><option value="each">The piece</option></select></Field>
            {f.unit === "each" ? <div><Field label="Length of one piece (cm)"><input className={inputCls} inputMode="decimal" value={f.pieceLenCm || ""} onChange={set("pieceLenCm")} /></Field>{!f.pieceLenCm && fromCode ? <button type="button" className="min-h-[36px] text-xs font-semibold text-primary underline" onClick={() => setF({ ...f, pieceLenCm: String(fromCode) })}>The code says {fromCode} cm. Use it</button> : null}</div> : null}
            <div><Field label="Made from (cord code)"><input className={inputCls} value={f.madeFrom || ""} maxLength={60} onChange={set("madeFrom")} /></Field>{!f.madeFrom && data.madeFromSuggestion ? <button type="button" className="min-h-[36px] break-all text-left text-xs font-semibold text-primary underline" onClick={() => setF({ ...f, madeFrom: data.madeFromSuggestion! })}>{data.madeFromSuggestion} looks like its cord. Use it</button> : null}</div>
            {f.madeFrom ? <Field label={f.unit === "each" ? "Cord for one piece (cm)" : "Metres of cord for each metre"}><input className={inputCls} inputMode="decimal" value={f.cordQty || ""} onChange={set("cordQty")} /></Field> : null}
            <Field label="Default metres per spool"><input className={inputCls} inputMode="decimal" value={f.boxQty || ""} onChange={set("boxQty")} /></Field>
            <Field label={f.unit === "each" ? "Price per piece (R)" : "Price per metre (R)"}><input className={inputCls} inputMode="decimal" value={f.pricePerM || ""} onChange={set("pricePerM")} /></Field>
            <Field label="Sage code (optional)"><input className={inputCls} value={f.sageCode || ""} maxLength={40} onChange={set("sageCode")} /></Field>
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
          <p className="mt-3 text-xs text-gray-600">{data.bom.length ? "Raw material: " + data.bom.map((b) => b.name + " (" + b.kgPer100m + " kg per 100 m)").join("; ") + ". " : "No recipe yet. "}<Link href={"/materials?tab=recipes&product=" + encodeURIComponent(code)} className="font-semibold text-primary underline">{data.bom.length ? "Change the recipe" : "Add the recipe"}</Link></p>
          <div className="mt-4 flex justify-end gap-2"><Btn kind="plain" type="button" onClick={onClose}>Cancel</Btn><Btn type="button" disabled={s.busy} onClick={save}>{s.busy ? "Saving..." : "Save"}</Btn></div>
        </>
      )}
    </Modal>
  );
}
const str = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
const LABEL: Record<string, string> = { pieceLenCm: "length of one piece", tapesAcross: "tapes across", widthMm: "width", pieceWeightGpm: "piece weight", boxQty: "default metres per spool", pricePerM: "price per metre", runRateMpm: "speed", minStockM: "minimum stock", maxStockM: "maximum stock" };
