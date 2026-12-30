import { useMoney } from "../money";
import { antexLogoSvg } from "../brand/logo";
import { useState } from "react";
import { Link } from "wouter";
import { Btn, Card, Field, Notice, PageHead, Table, inputCls, useLoad } from "@/components/erp";
import { openAndPrint } from "@/lib/orderForms";
import { PAGE_CSS } from "@/lib/printKit";
import { usePermissions } from "@/lib/permissions";
import { Stat, axApi, fmtM, fmtNum, saDayOf, send, useLookups } from "../shared";
import { Modal, TabBar, useDebounced } from "../reports/kit";
import { Advanced, useMode } from "../mode";

// Costing: yarn prices with effective dates, cost per metre (recipe plus machine time at the minute rate), the quote builder, and in advanced mode job cost against the quote and margin by customer.
// "est." marks a figure that rests on a guess: a default or stopwatch speed, an assumed head count, or a yarn with no price.
const td = "p-2"; const tdn = "whitespace-nowrap p-2 text-right tabular-nums";
const money = (n: number | null | undefined, d = 2) => (n === null || n === undefined ? "" : "R " + n.toLocaleString("en-ZA", { minimumFractionDigits: d, maximumFractionDigits: d }));
const pct = (n: number | null | undefined) => (n === null || n === undefined ? "" : fmtNum(n, 1) + "%");
const Est = () => <span className="ml-1 text-xs font-normal text-amber-700" title="Rests on a guess, not a measurement">est.</span>;

type Cost = { code: string; name: string; dept: string; hasRecipe: boolean; allowancePct: number; minuteRate: number | null; cannot: string | null; lines: { code: string; name: string; kgPer100m: number; pricePerKg: number | null; costPerM: number | null }[]; yarnPerM: number; machinePerM: number | null; costPerM: number | null; missingPrices: number; conversion: { ratePerHead: number; rateSource: string; rateEst: boolean; heads: number; headsEst: boolean; minutesPerM: number }; pricePerM: number | null; marginPct: number | null; est: { speed: boolean; heads: boolean; prices: boolean; recipe: boolean } };
const SRC: Record<string, string> = { measured: "measured on the floor", product: "the product's own run rate", default: "the department default" };

// ---------------------------------------------------------------- cost per metre
function CostDetail({ code, onClose }: { code: string; onClose: () => void }) {
  const { data, err } = useLoad<Cost>(() => axApi("/costing/product/" + encodeURIComponent(code)), [code]); const { mode } = useMode();
  return (
    <Card title={"Cost per metre: " + (data ? data.name : code)} className="mb-4">
      <Notice>{err}</Notice>
      {data && (
        <div className="text-sm">
          {!data.hasRecipe ? <p className="text-amber-800">This product has no yarn recipe, so only the machine time can be costed. Add the recipe under <Link href="/materials?tab=recipes" className="underline">Raw materials, Recipes</Link>.</p> : (
            <Table head={["Yarn", "Kg per 100 m", "Price per kg", "Cost per metre"]} empty="">
              {data.lines.map((l) => <tr key={l.code} className="border-t border-gray-100"><td className={td}>{l.name}<div className="text-xs text-gray-500">{l.code}</div></td><td className={tdn}>{fmtNum(l.kgPer100m, 3)}</td><td className={tdn}>{l.pricePerKg === null ? <span className="text-red-700">No price</span> : money(l.pricePerKg)}</td><td className={tdn}>{l.costPerM === null ? "" : money(l.costPerM, 4)}</td></tr>)}
            </Table>
          )}
          {data.cannot && <p className="mt-2 text-amber-800" role="status">{data.cannot}</p>}
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            <Stat label={<>Yarn per metre{data.est.prices && <Est />}</>} value={money(data.yarnPerM, 4)} sub={"With " + data.allowancePct + "% waste allowance"} />
            <Stat label={<>Machine per metre{(data.est.speed || data.est.heads) && <Est />}</>} value={data.machinePerM === null ? "Cannot say" : money(data.machinePerM, 4)} sub={fmtNum(data.conversion.minutesPerM, 4) + " min" + (data.minuteRate === null ? ", no minute rate" : " at " + money(data.minuteRate, 3) + " a minute")} />
            <Stat label="Cost per metre" value={data.costPerM === null ? "Cannot say" : money(data.costPerM, 4)} tone={data.missingPrices ? "warn" : undefined} sub={data.missingPrices ? data.missingPrices + " yarn without a price" : undefined} />
            <Stat label="Selling price" value={data.pricePerM ? money(data.pricePerM, 2) : "Not set"} sub={data.marginPct !== null ? "Margin " + pct(data.marginPct) : undefined} />
          </div>
          <Advanced>
            <p className="mt-3 text-xs text-gray-600">Run rate {fmtNum(data.conversion.ratePerHead, 2)} m a minute a head, from {SRC[data.conversion.rateSource] || data.conversion.rateSource}{data.conversion.rateEst ? " (est.)" : ""}; {data.conversion.heads} head{data.conversion.heads === 1 ? "" : "s"}{data.conversion.headsEst ? " (est.: head counts not yet confirmed on site)" : ""}.</p>
          </Advanced>
          {mode === "basic" && (data.est.speed || data.est.heads) && <p className="mt-2 text-xs text-amber-800">The machine part is est.: it uses a default speed until enough runs are measured.</p>}
        </div>
      )}
      <div className="mt-3 flex justify-end"><Btn kind="plain" type="button" onClick={onClose}>Close</Btn></div>
    </Card>
  );
}
function CostList() {
  const { lookups } = useLookups(); const [q, setQ] = useState(""); const dq = useDebounced(q); const [dept, setDept] = useState(""); const [open, setOpen] = useState("");
  const { data, err } = useLoad<{ rows: any[]; minuteRate: number | null; counted: string }>(() => axApi("/costing/products?dept=" + dept + (dq.trim() ? "&q=" + encodeURIComponent(dq.trim()) : "")), [dept, dq]); const { mode } = useMode();
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">Yarn from the recipe plus machine time at the minute rate{data && data.minuteRate !== null ? " (" + money(data.minuteRate, 3) + " a minute, worked out over " + data.counted + ")" : ""}. A department with no minute rate shows no machine cost. Only products with a recipe are listed.</p>
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3">
        <label className="block text-xs font-medium text-gray-500">Search<input className={inputCls + " mt-0.5 !w-56"} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Code or name" /></label>
        <label className="block text-xs font-medium text-gray-500">Department<select className={inputCls + " mt-0.5 !w-44"} value={dept} onChange={(e) => setDept(e.target.value)}><option value="">All</option>{(lookups?.departments || []).map((d: any) => <option key={d.key} value={d.key}>{d.name}</option>)}</select></label>
      </div>
      {open && <CostDetail key={open} code={open} onClose={() => setOpen("")} />}
      <Notice>{err}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <Table head={["Product", "Yarn a metre", "Machine a metre", "Cost a metre", "Selling price", "Margin"]} empty="No product with a recipe matches.">
          {(data?.rows || []).map((r) => <tr key={r.code} className="cursor-pointer border-t border-gray-100 hover:bg-gray-50" onClick={() => setOpen(r.code)}><td className={td}><span className="font-medium text-primary underline">{r.name}</span><div className="text-xs text-gray-500">{r.code}</div></td>
            <td className={tdn}>{money(r.yarnPerM, 4)}{r.est.prices && <Est />}</td><td className={tdn}>{r.machinePerM === null ? "Cannot say" : money(r.machinePerM, 4)}{(r.est.speed || r.est.heads) && mode === "advanced" ? <Est /> : null}</td><td className={tdn + " font-semibold"}>{r.costPerM === null ? "" : money(r.costPerM, 4)}</td><td className={tdn}>{r.pricePerM ? money(r.pricePerM) : ""}</td><td className={tdn}>{r.marginPct === null ? "" : pct(r.marginPct)}</td></tr>)}
        </Table>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- quote builder
function Quote() {
  const [q, setQ] = useState(""); const dq = useDebounced(q); const [prod, setProd] = useState<{ code: string; name: string } | null>(null);
  const found = useLoad<{ rows: { code: string; name: string }[] }>(() => !prod && dq.trim().length >= 2 ? axApi("/products?limit=8&q=" + encodeURIComponent(dq.trim())) : Promise.resolve({ rows: [] }), [dq, prod]);
  const [metres, setMetres] = useState(""); const [margin, setMargin] = useState("20"); const [customer, setCustomer] = useState(""); const [res, setRes] = useState<any>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const run = async () => {
    setErr(""); setRes(null); const m = Number(metres.replace(",", ".")), g = Number(margin.replace(",", ".")); if (!prod) return setErr("Choose the product."); if (!(m > 0)) return setErr("Enter the metres."); if (!(g >= 0 && g < 95)) return setErr("The margin is a percent from 0 to under 95.");
    setBusy(true); try { setRes(await axApi("/costing/quote", send("POST", { productCode: prod.code, metres: m, marginPct: g, customer: customer.trim() }))); } catch (x: any) { setErr(x.message); } setBusy(false);
  };
  const print = () => {
    const e = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const body = antexLogoSvg("10mm") + "<h1>Quote</h1><p>" + e(res.no) + " | " + saDayOf(res.date) + " | valid for " + res.validDays + " days" + (res.customer ? "<br><strong>For:</strong> " + e(res.customer) : "") + "</p><table><thead><tr><th>Product</th><th>Metres</th><th>Price per metre</th><th>Total</th></tr></thead><tbody><tr><td>" + e(res.productName) + "<br>" + e(res.productCode) + "</td><td style='text-align:right'>" + fmtNum(res.metres) + "</td><td style='text-align:right'>" + money(res.pricePerM, 4) + "</td><td style='text-align:right'>" + money(res.total) + "</td></tr></tbody></table><p>Prices exclude VAT.</p>";
    if (!openAndPrint("Quote " + res.no, PAGE_CSS.a4 + "body{font:13px Arial,sans-serif}h1{font-size:20px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:6px 8px;text-align:left}", body)) alert("The print window was blocked. Allow pop-ups for this site and try again.");
  };
  return (
    <div className="max-w-3xl">
      <p className="mb-3 text-sm text-gray-600">Pick the product, the metres and the margin you want. The price per metre is the cost per metre divided by one minus the margin, so a 20% margin means the cost is 80% of the price.</p>
      <div className="grid gap-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          {prod ? <div className="flex items-center justify-between rounded border border-gray-200 bg-gray-50 p-2 text-sm"><span><strong>{prod.name}</strong><span className="block text-xs text-gray-500">{prod.code}</span></span><button type="button" className="text-xs underline" onClick={() => { setProd(null); setQ(""); setRes(null); }}>Change</button></div> : (
            <div><Field label="Product (two letters of the code or name)"><input className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" /></Field>
              {(found.data?.rows || []).length > 0 && <ul className="mt-1 max-h-48 overflow-auto rounded-xl border border-gray-200 bg-white shadow-sm">{found.data!.rows.map((p) => <li key={p.code}><button type="button" className="block w-full px-2 py-1.5 text-left text-sm hover:bg-gray-50" onClick={() => setProd({ code: p.code, name: p.name })}>{p.name}<span className="ml-2 text-xs text-gray-500">{p.code}</span></button></li>)}</ul>}</div>)}
        </div>
        <Field label="Metres"><input className={inputCls} inputMode="decimal" value={metres} onChange={(e) => setMetres(e.target.value)} /></Field>
        <Field label="Margin on the price (%)"><input className={inputCls} inputMode="decimal" value={margin} onChange={(e) => setMargin(e.target.value)} /></Field>
        <Field label="Customer (optional, shown on the quote)"><input className={inputCls} value={customer} onChange={(e) => setCustomer(e.target.value)} /></Field>
        <div className="flex items-end"><Btn type="button" disabled={busy} onClick={run}>{busy ? "Working..." : "Work out the price"}</Btn></div>
      </div>
      <div className="mt-3"><Notice>{err}</Notice></div>
      {res && (
        <Card title="The quote" className="mt-3">
          <div className="grid gap-3 sm:grid-cols-3"><Stat label={<>Cost per metre{(res.est.speed || res.est.heads) && <Est />}</>} value={money(res.costPerM, 4)} /><Stat label="Price per metre" value={money(res.pricePerM, 4)} tone="good" /><Stat label={"Total for " + fmtM(res.metres)} value={money(res.total)} tone="good" /></div>
          {(res.est.speed || res.est.heads) && <p className="mt-2 text-xs text-amber-800">The machine time in this cost is est.: the speed is a default until enough runs are measured.</p>}
          <div className="mt-3 flex justify-end"><Btn type="button" onClick={print}>Print the quote</Btn></div>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- yarn prices (administrators change them)
function Prices() {
  const { isAdmin } = usePermissions(); const [q, setQ] = useState(""); const dq = useDebounced(q); const [show, setShow] = useState("recipe"); const [stamp, setStamp] = useState(0);
  const { data, err } = useLoad<any[]>(() => axApi("/costing/prices?show=" + show + (dq.trim() ? "&q=" + encodeURIComponent(dq.trim()) : "")), [show, dq, stamp]);
  const [edit, setEdit] = useState<any>(null);
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">The price per kg of each yarn, from a date. A price dated in the future starts on that day. Receiving a delivery with a price also records it.{!isAdmin && " Only an administrator can change prices."}</p>
      <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white shadow-sm p-3">
        <label className="block text-xs font-medium text-gray-500">Search<input className={inputCls + " mt-0.5 !w-56"} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Code or name" /></label>
        <label className="block text-xs font-medium text-gray-500">Show<select className={inputCls + " mt-0.5 !w-52"} value={show} onChange={(e) => setShow(e.target.value)}><option value="recipe">Yarns used in recipes</option><option value="priced">Yarns with a price</option><option value="all">All materials</option></select></label>
      </div>
      <Notice>{err}</Notice>
      {!data && !err ? <p className="text-sm text-gray-500" role="status">Loading...</p> : (
        <Table head={["Material", "Price per kg", "From", "Next price", "In recipes", ""]} empty="No material matches.">
          {(data || []).map((m) => <tr key={m.code} className="border-t border-gray-100"><td className={td}>{m.name}<div className="text-xs text-gray-500">{m.code}</div></td><td className={tdn}>{m.price === null ? <span className="text-red-700">No price</span> : money(m.price)}</td><td className={td}>{m.effectiveFrom || ""}</td><td className={tdn}>{m.nextPrice ? money(m.nextPrice) + " from " + m.nextFrom : ""}</td><td className={tdn}>{m.inRecipes || ""}</td><td className={td}>{isAdmin && <Btn kind="plain" type="button" onClick={() => setEdit(m)}>Set price</Btn>}</td></tr>)}
        </Table>
      )}
      {edit && <PriceForm m={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); setStamp((s) => s + 1); }} />}
    </div>
  );
}

function PriceForm({ m, onClose, onDone }: { m: any; onClose: () => void; onDone: () => void }) {
  const [price, setPrice] = useState(m.price ? String(m.price) : ""); const [from, setFrom] = useState(new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" })); const [note, setNote] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const save = async () => { setErr(""); const p = Number(price.replace(",", ".")); if (!(p > 0)) return setErr("Enter the price per kg."); setBusy(true); try { await axApi("/costing/prices/" + encodeURIComponent(m.code), send("PUT", { pricePerKg: p, effectiveFrom: from, note })); onDone(); } catch (x: any) { setErr(x.message); } setBusy(false); };
  return (
    <Modal title={"Price of " + m.name} onClose={onClose}>
      <Notice>{err}</Notice>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Price per kg (rand)"><input className={inputCls} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></Field><Field label="Starts on"><input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} /></Field></div>
      <Field label="Note (optional)" className="mt-3"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <div className="mt-4 flex justify-end gap-2"><Btn kind="plain" type="button" onClick={onClose}>Cancel</Btn><Btn type="button" disabled={busy} onClick={save}>{busy ? "Saving..." : "Save price"}</Btn></div>
    </Modal>
  );
}

// ---------------------------------------------------------------- advanced: job cost and margin by customer
function Jobs() {
  const [st, setSt] = useState("done"); const [take, setTake] = useState(50);
  const { data, err } = useLoad<{ rows: any[]; total: number; note: string }>(() => axApi("/costing/jobs?status=" + st + "&limit=" + take), [st, take]);
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">{data ? data.note : "Loading..."}</p>
      <label className="mb-3 block text-xs font-medium text-gray-500">Show<select className={inputCls + " mt-0.5 !w-44"} value={st} onChange={(e) => setSt(e.target.value)}><option value="done">Finished jobs</option><option value="open">Jobs still open</option></select></label>
      <Notice>{err}</Notice>
      {data && <Table head={["Job", "Product", "Made", "Yarn", "Machine", "Actual a metre", "Quoted a metre", "Over or under", "Margin"]} empty="No job with output yet.">
        {data.rows.map((j) => <tr key={j.id} className="border-t border-gray-100"><td className={td}><Link href={"/planning/job/" + j.id} className="text-primary underline">{j.no}</Link><div className="text-xs text-gray-500">{j.customer}</div></td><td className={td}>{j.productCode}</td><td className={tdn}>{fmtM(j.producedM)}</td>
          <td className={tdn}>{j.yarnCost === null ? "Cannot say" : money(j.yarnCost, 0)}{j.est.yarnPrice || j.est.noYarn ? <Est /> : null}<div className="text-xs text-gray-500">{j.yarnKg === null ? (j.est.noYarn ? "from the recipe" : "none issued") : fmtNum(j.yarnKg, 1) + " kg"}</div></td><td className={tdn}>{j.machineCost === null ? "Cannot say" : money(j.machineCost, 0)}<div className="text-xs text-gray-500">{fmtNum(j.machineMin)} min</div></td>
          <td className={tdn}>{money(j.actualPerM, 4)}</td><td className={tdn}>{j.quotedPerM === null ? "" : money(j.quotedPerM, 4)}{j.est.standardQuote ? <Est /> : null}</td>
          <td className={tdn + (j.variance > 0 ? " font-semibold text-red-700" : "")}>{j.variance === null ? "" : (j.variance > 0 ? "+" : "") + money(j.variance, 0)}<div className="text-xs">{j.variancePct === null ? "" : pct(j.variancePct)}</div></td><td className={tdn}>{j.marginPct === null ? (j.cannot ? <span className="text-xs text-amber-800">Cannot say: {j.cannot}</span> : "") : pct(j.marginPct)}</td></tr>)}
      </Table>}
      {data && data.total > data.rows.length ? <p className="mt-2 text-xs text-gray-500">Showing {data.rows.length} of {data.total}. <button type="button" className="text-primary underline" onClick={() => setTake(take + 50)}>Show 50 more</button></p> : null}
      {data && data.total >= 300 ? <p className="mt-1 text-xs text-gray-500">Only the 300 most recent jobs are costed here.</p> : null}
    </div>
  );
}
function Margin() {
  const { data, err } = useLoad<{ from: string; to: string; rows: any[]; note: string }>(() => axApi("/costing/margin"), []);
  return (
    <div>
      <p className="mb-3 text-sm text-gray-600">{data ? "Jobs finished from " + data.from + " to " + data.to + ". " + data.note : "Loading..."}</p>
      <Notice>{err}</Notice>
      {data && <Table head={["Customer", "Jobs", "Metres", "Cost", "Revenue", "Margin"]} empty="No finished jobs in the period.">
        {data.rows.map((r) => <tr key={r.customer} className="border-t border-gray-100"><td className={td + " font-medium"}>{r.customer}</td><td className={tdn}>{r.jobs}{r.unpriced ? <div className="text-xs text-gray-500">{r.unpriced} unpriced</div> : null}{r.uncosted ? <div className="text-xs text-gray-500">{r.uncosted} cannot be costed</div> : null}</td><td className={tdn}>{fmtM(r.metres)}</td><td className={tdn}>{money(r.cost, 0)}{r.est ? <Est /> : null}</td><td className={tdn}>{r.revenue ? money(r.revenue, 0) : ""}</td><td className={tdn + (r.marginPct !== null && r.marginPct < 0 ? " font-semibold text-red-700" : "")}>{r.marginPct === null ? "" : pct(r.marginPct)}</td></tr>)}
      </Table>}
    </div>
  );
}

// ---------------------------------------------------------------- the page
export default function Costing({ tab }: { tab?: string }) {
  const { mode } = useMode(); const adv = mode === "advanced"; const { money, loading } = useMoney();
  const tabs = [{ key: "cost", label: "Cost per metre", href: "/costing/cost" }, { key: "quote", label: "Quote", href: "/costing/quote" }, { key: "prices", label: "Yarn prices", href: "/costing/prices" }, ...(adv ? [{ key: "jobs", label: "Job cost", href: "/costing/jobs" }, { key: "margin", label: "Margin by customer", href: "/costing/margin" }] : [])];
  const t = tabs.some((x) => x.key === tab) ? tab! : "cost";
  if (!money) return loading ? <p className="text-sm text-gray-600" role="status">Loading...</p> : <Notice>Prices and costs are only shown to supervisors, planners, the back office and management.</Notice>;
  return (
    <div>
      <PageHead title="Costing" sub="What a metre costs to make, what to charge, and what a job really cost." />
      <TabBar label="Costing" active={t} tabs={tabs} />
      {t === "quote" ? <Quote /> : t === "prices" ? <Prices /> : t === "jobs" ? <Jobs /> : t === "margin" ? <Margin /> : <CostList />}
    </div>
  );
}
