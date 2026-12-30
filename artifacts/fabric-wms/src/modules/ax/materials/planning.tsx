import { useState } from "react";
import { Link, useLocation } from "wouter";
import { Btn, Card, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { RISK_COLOUR, axApi, fmtKg, fmtNum, fmtRand, send } from "../shared";
import { useDebounced } from "../reports/kit";
import { Advanced, useMode } from "../mode";

// The two planning tabs of Raw materials: days of cover with reorder suggestions, and the yarn recipe of each product (editor and CSV import).
const td = "p-2"; const tdn = "whitespace-nowrap p-2 text-right tabular-nums";

// ---------------------------------------------------------------- days of cover and reorder
type Cover = { code: string; name: string; supplier: string; onHand: number; available: number; kgPerDay: number; coverDays: number | null; onOrder: number; leadDays: number; leadEst: boolean; orderBy: string | null; state: string; suggestKg: number; price: number | null };
const STATE: Record<string, [string, string]> = { out: ["Out", RISK_COLOUR.late], order_now: ["Order now", RISK_COLOUR.late], soon: ["Order soon", RISK_COLOUR.at_risk], on_order: ["On order", RISK_COLOUR.on_track], ok: ["Enough", RISK_COLOUR.on_track], no_use: ["No recent use", RISK_COLOUR.no_date] };

export function CoverTab() {
  const { mode } = useMode(); const [, go] = useLocation(); const [q, setQ] = useState(""); const dq = useDebounced(q); const [only, setOnly] = useState(true);
  const { data, err } = useLoad<{ windowDays: number; workingDays: number; rows: Cover[] }>(() => axApi("/materials/cover"), []);
  const [pick, setPick] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [e2, setE2] = useState("");
  const rows = (data?.rows || []).filter((r) => (!only || ["out", "order_now", "soon"].includes(r.state)) && (!dq.trim() || (r.code + " " + r.name).toLowerCase().includes(dq.trim().toLowerCase())));
  const kgOf = (r: Cover) => (pick[r.code] !== undefined ? pick[r.code] : r.suggestKg > 0 ? String(r.suggestKg) : "");
  const lines = rows.map((r) => ({ code: r.code, kg: Number(String(kgOf(r)).replace(",", ".")) })).filter((l) => l.kg > 0);
  const make = async () => {
    setBusy(true); setMsg(""); setE2("");
    try { const r = await axApi<any>("/purchasing/pos/from-reorder", send("POST", { lines })); setMsg(r.made.length + " draft order" + (r.made.length === 1 ? "" : "s") + " made" + (r.skipped.length ? ". Left out (no supplier set on the material): " + r.skipped.map((s: any) => s.code || s).join(", ") : "") + "."); if (r.made.length) setTimeout(() => go("/purchasing/orders"), 1200); } catch (x: any) { setE2(x.message); }
    setBusy(false);
  };
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">How many days each yarn will last at the recent rate of use ({data ? data.workingDays + " working days of the last " + data.windowDays : "..."}) plus what planned jobs still need. "Order by" allows for the supplier's lead time{mode === "advanced" ? " (est. when the supplier has no lead time set)" : ""}.</p>
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3">
        <label className="block text-xs font-medium text-gray-500">Search<input className={inputCls + " mt-0.5 !w-56"} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Code or name" /></label>
        <label className="flex items-center gap-2 pb-1.5 text-sm"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Only what needs ordering</label>
        <div className="ml-auto"><Btn type="button" disabled={busy || !lines.length} onClick={make}>{busy ? "Making..." : "Make a purchase order from " + lines.length + " line" + (lines.length === 1 ? "" : "s")}</Btn></div>
      </div>
      <Notice>{err}</Notice><Notice>{e2}</Notice><Notice kind="ok">{msg}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <Table head={["Material", "On hand", "Use a day", "Days of cover", "On order", "Order by", "State", "Order (kg)"]} empty={only ? "Nothing needs ordering now." : "No material matches."}>
          {rows.slice(0, 200).map((r) => { const [word, colour] = STATE[r.state] || [r.state, "#666"]; return (
            <tr key={r.code} className="border-t border-gray-100 align-top">
              <td className={td}><Link href={"/materials/" + encodeURIComponent(r.code)} className="font-medium text-primary underline">{r.name}</Link><div className="text-xs text-gray-500">{r.code}{r.supplier ? " | " + r.supplier : " | no supplier set"}</div></td>
              <td className={tdn}>{fmtNum(r.available, 0)} kg</td><td className={tdn}>{r.kgPerDay ? fmtNum(r.kgPerDay, 1) + " kg" : ""}</td>
              <td className={tdn + (r.coverDays !== null && r.coverDays < r.leadDays ? " font-semibold text-red-700" : "")}>{r.coverDays === null ? "" : fmtNum(r.coverDays, 0) + " days"}</td>
              <td className={tdn}>{r.onOrder ? fmtNum(r.onOrder, 0) + " kg" : ""}</td>
              <td className={td}>{r.orderBy || ""}<Advanced>{r.orderBy ? <div className="text-xs text-gray-500">lead {r.leadDays} days{r.leadEst ? " est." : ""}</div> : null}</Advanced></td>
              <td className={td}><span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium" style={{ color: colour }}><span className="inline-block h-2 w-2 rounded-full" style={{ background: colour }} />{word}</span></td>
              <td className={td}><input aria-label={"Kg to order of " + r.code} className={inputCls + " !w-24"} inputMode="decimal" value={kgOf(r)} onChange={(e) => setPick({ ...pick, [r.code]: e.target.value })} /><Advanced>{r.price && kgOf(r) ? <div className="text-xs text-gray-500">about {fmtRand(Number(kgOf(r).replace(",", ".")) * r.price)}</div> : null}</Advanced></td>
            </tr>); })}
        </Table>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- recipes
type RList = { rows: { code: string; name: string; dept: string; lines: number; kg100: number | null; openJobs: number }[]; summary?: { products: number; withRecipe: number; openNoRecipe: number } };
type Detail = { product: { code: string; name: string; dept: string; gpm: number | null }; lines: { code: string; name: string; kgPer100m: number; pricePerKg: number | null; costPerM: number | null }[]; allowancePct: number; yarnPerM: number; missingPrices: number; recipeGpm: number | null; gpmCheck: string };

function Editor({ code, onClose, onSaved }: { code: string; onClose: () => void; onSaved: () => void }) {
  const { data, err } = useLoad<Detail>(() => axApi("/materials/recipes/" + encodeURIComponent(code)), [code]);
  const [rows, setRows] = useState<{ code: string; kg: string }[] | null>(null); const [add, setAdd] = useState(""); const dadd = useDebounced(add);
  const found = useLoad<{ rows: { code: string; name: string }[] }>(() => dadd.trim().length >= 2 ? axApi("/materials?show=all&limit=8&q=" + encodeURIComponent(dadd.trim())) : Promise.resolve({ rows: [] }), [dadd]);
  const [busy, setBusy] = useState(false); const [e2, setE2] = useState(""); const [ok, setOk] = useState(false);
  if (data && !rows) setRows(data.lines.map((l) => ({ code: l.code, kg: String(l.kgPer100m) })));
  const names = new Map((data?.lines || []).map((l) => [l.code, l.name]));
  const save = async () => {
    setE2(""); const lines = (rows || []).map((r) => ({ code: r.code, kgPer100m: Number(r.kg.replace(",", ".")) }));
    if (lines.some((l) => !(l.kgPer100m > 0))) return setE2("Every line needs kg per 100 m above zero.");
    setBusy(true); try { await axApi("/materials/recipes/" + encodeURIComponent(code), send("PUT", { lines })); setOk(true); onSaved(); } catch (x: any) { setE2(x.message); } setBusy(false);
  };
  return (
    <Card title={"Recipe: " + (data ? data.product.name : code)} className="mb-4">
      <Notice>{err}</Notice><Notice>{e2}</Notice><Notice kind="ok">{ok ? "Saved." : ""}</Notice>
      {rows && (
        <>
          <p className="mb-2 text-sm text-gray-600">Kilograms of each yarn for 100 metres of this product, before the waste allowance ({data?.allowancePct}%, set under Settings, Settings). An empty list removes the recipe.</p>
          <Table head={["Material", "Kg per 100 m", ""]} empty="No lines yet. Search for a yarn below to add one.">
            {rows.map((r, i) => <tr key={r.code} className="border-t border-gray-100"><td className={td}>{names.get(r.code) || r.code}<div className="text-xs text-gray-500">{r.code}</div></td>
              <td className={td}><input aria-label={"Kg per 100 m of " + r.code} className={inputCls + " !w-28"} inputMode="decimal" value={r.kg} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, kg: e.target.value } : x)))} /></td>
              <td className={td}><Btn kind="plain" type="button" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</Btn></td></tr>)}
          </Table>
          <div className="mt-3 max-w-md"><label className="block text-xs font-medium text-gray-500">Add a yarn (two letters of the code or name)<input className={inputCls + " mt-0.5"} value={add} onChange={(e) => setAdd(e.target.value)} autoComplete="off" /></label>
            {(found.data?.rows || []).length > 0 && <ul className="mt-1 max-h-40 overflow-auto rounded-xl border border-gray-200 bg-white shadow-sm">{found.data!.rows.filter((m) => !rows.some((r) => r.code === m.code)).map((m) => <li key={m.code}><button type="button" className="block w-full px-2 py-1.5 text-left text-sm hover:bg-gray-50" onClick={() => { names.set(m.code, m.name); setRows([...rows, { code: m.code, kg: "" }]); setAdd(""); }}>{m.name}</button></li>)}</ul>}</div>
          {data?.gpmCheck && <p className="mt-2 text-xs text-amber-800">{data.gpmCheck}</p>}
          <div className="mt-4 flex justify-end gap-2"><Btn kind="plain" type="button" onClick={onClose}>Close</Btn><Btn type="button" disabled={busy} onClick={save}>{busy ? "Saving..." : "Save recipe"}</Btn></div>
        </>
      )}
    </Card>
  );
}

const TEMPLATE = "product_code,material_code,kg_per_100m\n";
function ImportBox({ onDone }: { onDone: () => void }) {
  const [csv, setCsv] = useState(""); const [res, setRes] = useState<any>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const run = async (dry: boolean) => { setBusy(true); setErr(""); try { const r = await axApi<any>("/materials/recipes/import", send("POST", { csv, dryRun: dry })); setRes(r); if (!dry) onDone(); } catch (x: any) { setErr(x.message); } setBusy(false); };
  const file = (f?: File) => { if (f) f.text().then((t) => { setCsv(t); setRes(null); }); };
  return (
    <Card title="Import recipes from a file" className="mb-4">
      <p className="mb-2 text-sm text-gray-600">Antex's Fusion export does not hold yarn recipes, so they come in here. A file or pasted text with three columns: <code>product_code, material_code, kg_per_100m</code> (a header row is fine). Check first, then save. Lines that are wrong are listed and skipped; the rest are saved.</p>
      <div className="flex flex-wrap items-center gap-3"><input type="file" accept=".csv,.txt,text/csv" aria-label="Recipe file" onChange={(e) => file(e.target.files?.[0])} /><a className="text-sm text-primary underline" href={"data:text/csv;charset=utf-8," + encodeURIComponent(TEMPLATE)} download="recipes-template.csv">Download an empty file</a></div>
      <textarea className={inputCls + " mt-2 h-28 font-mono"} value={csv} onChange={(e) => { setCsv(e.target.value); setRes(null); }} placeholder={TEMPLATE + "WTSHOEL004BW,RWCOTTN020WHT,0.096"} aria-label="Recipe lines" />
      <Notice>{err}</Notice>
      <div className="mt-2 flex gap-2"><Btn type="button" kind="plain" disabled={busy || !csv.trim()} onClick={() => run(true)}>Check it</Btn><Btn type="button" disabled={busy || !csv.trim()} onClick={() => run(false)}>Save the good lines</Btn></div>
      {res && <div className="mt-3 text-sm"><p><strong>{res.valid}</strong> good line{res.valid === 1 ? "" : "s"} for {res.products} product{res.products === 1 ? "" : "s"}{res.dryRun ? " (not saved yet)" : ", saved"}. <strong className={res.errorCount ? "text-red-700" : ""}>{res.errorCount}</strong> with a problem.</p>
        {res.errors.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs text-red-700">{res.errors.map((e: any) => <li key={e.line}>Line {e.line}: {e.message}</li>)}</ul>}</div>}
    </Card>
  );
}

export function RecipesTab() {
  const [q, setQ] = useState(""); const dq = useDebounced(q); const [show, setShow] = useState("with"); const [open, setOpen] = useState(() => new URLSearchParams(window.location.search).get("product") || ""); const [stamp, setStamp] = useState(0); const [imp, setImp] = useState(false);
  const { data, err } = useLoad<RList>(() => axApi("/materials/recipes?show=" + show + (dq.trim() ? "&q=" + encodeURIComponent(dq.trim()) : "")), [show, dq, stamp]);
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">The yarn each product needs for 100 metres. Shortages, capacity, the job card and costing all use these recipes. {data?.summary ? data.summary.withRecipe + " of " + data.summary.products + " products have one" + (data.summary.openNoRecipe ? "; " + data.summary.openNoRecipe + " have open jobs and none." : ".") : ""}</p>
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3">
        <label className="block text-xs font-medium text-gray-500">Search<input className={inputCls + " mt-0.5 !w-56"} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Product code or name" /></label>
        <label className="block text-xs font-medium text-gray-500">Show<select className={inputCls + " mt-0.5 !w-56"} value={show} onChange={(e) => setShow(e.target.value)}><option value="with">Products with a recipe</option><option value="without">Products with no recipe (open jobs first)</option><option value="all">All products</option></select></label>
        <div className="ml-auto"><Btn kind="plain" type="button" onClick={() => setImp(!imp)}>{imp ? "Hide import" : "Import from a file"}</Btn></div>
      </div>
      {imp && <ImportBox onDone={() => setStamp((s) => s + 1)} />}
      {open && <Editor key={open} code={open} onClose={() => setOpen("")} onSaved={() => setStamp((s) => s + 1)} />}
      <Notice>{err}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <Table head={["Product", "Department", "Yarn lines", "Kg per 100 m", "Open jobs", ""]} empty="No product matches.">
          {(data?.rows || []).slice(0, 200).map((r) => <tr key={r.code} className="border-t border-gray-100"><td className={td}>{r.name}<div className="text-xs text-gray-500">{r.code}</div></td><td className={td}>{r.dept}</td><td className={tdn}>{r.lines || ""}</td><td className={tdn}>{r.kg100 === null ? "" : fmtNum(r.kg100, 3)}</td><td className={tdn}>{r.openJobs || ""}</td><td className={td}><Btn kind="plain" type="button" onClick={() => setOpen(r.code)}>{r.lines ? "Edit recipe" : "Add recipe"}</Btn></td></tr>)}
        </Table>
      )}
    </div>
  );
}
export { fmtKg };
