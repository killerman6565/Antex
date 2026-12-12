import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { PageHead, Btn, Card, Notice, Field, inputCls } from "@/components/erp";
import { ProductBox, type Product } from "../orders/ProductBox";
import { axApi, send, useLookups, fmtNum, minutesText, todaySA } from "../shared";

type Line = { key: number; code: string; product: Product | null; qty: string; note: string; hint?: string; candidates?: Product[] };
type Quote = { ratePerHead: number; rateSource: string; machines: number; minutesOnOneHead: number };
type Parsed = { customer: string; po: string; due: string; lines: { raw: string; productCode: string; qty: number | null; confidence: string; candidates: Product[] }[]; note: string };

let nextKey = 1;
const blank = (): Line => ({ key: nextKey++, code: "", product: null, qty: "", note: "" });

function QuoteLine({ line }: { line: Line }) {
  const { lookups, deptName } = useLookups();
  const [quote, setQuote] = useState<Quote | null>(null); const [err, setErr] = useState("");
  const qty = Number(line.qty); const code = line.product?.code || "";
  useEffect(() => {
    setQuote(null); setErr("");
    if (!code || !(qty > 0)) return;
    let live = true;
    const t = setTimeout(() => axApi<Quote>("/plan/quote?product=" + encodeURIComponent(code) + "&metres=" + qty).then((q) => { if (live) setQuote(q); }).catch((e) => { if (live) setErr(e.message); }), 400);
    return () => { live = false; clearTimeout(t); };
  }, [code, qty]);
  const p = line.product; if (!p) return null;
  const ms = (lookups?.machines || []).filter((m) => m.dept === p.dept && m.kind === "production");
  const down = ms.filter((m) => m.status === "down").length;
  // shortcut: earliest finish = now + one-head time shared over the working machines, ignores queue already booked, use /plan for the real answer.
  const finish = quote && quote.machines > 0 ? new Date(Date.now() + (quote.minutesOnOneHead / quote.machines) * 60000) : null;
  return (
    <div className="mt-1 rounded bg-gray-50 px-2 py-1 text-xs text-gray-600">
      {deptName(p.dept)}, {ms.length} machine{ms.length === 1 ? "" : "s"}{down ? " (" + down + " down)" : ""}{p.packaging ? ", packed in " + p.packaging : ""}.
      {err ? <span className="ml-1 text-red-700">{err}</span> : quote ? <span className="ml-1">Speed {fmtNum(quote.ratePerHead, 2)} m/min a head{quote.rateSource && quote.rateSource !== "measured" ? " (est.)" : ""}. {minutesText(quote.minutesOnOneHead)} on one head{quote.machines > 1 ? ", about " + minutesText(quote.minutesOnOneHead / quote.machines) + " across " + quote.machines + " machines" : ""}.{finish ? " Earliest finish about " + finish.toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) + " (est.)." : ""}</span> : qty > 0 ? <span className="ml-1">Working out the time...</span> : <span className="ml-1">Enter the metres for a time estimate.</span>}
    </div>
  );
}

export default function OrderNew(_p: any) {
  const [, go] = useLocation();
  const [stock, setStock] = useState(false);
  const [customer, setCustomer] = useState(""); const [custOpts, setCustOpts] = useState<string[]>([]); const [custOpen, setCustOpen] = useState(false);
  const [po, setPo] = useState(""); const [due, setDue] = useState(""); const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>(() => [blank()]);
  const [pasteOpen, setPasteOpen] = useState(false); const [paste, setPaste] = useState(""); const [parsedNote, setParsedNote] = useState("");
  const [err, setErr] = useState(""); const [info, setInfo] = useState(""); const [busy, setBusy] = useState(false); const [bad, setBad] = useState<Set<number>>(new Set());
  const source = useRef<"back_office" | "pasted">("back_office");
  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const focusLine = (key: number) => setTimeout(() => (document.querySelector('[data-line="' + key + '"][data-role="product"]') as HTMLElement | null)?.focus(), 30);

  useEffect(() => {
    if (!custOpen || stock) return; let live = true;
    const t = setTimeout(() => axApi<{ name: string }[]>("/customers?limit=12&q=" + encodeURIComponent(customer.trim())).then((r) => { if (live) setCustOpts(r.map((c) => c.name)); }).catch(() => {}), 200);
    return () => { live = false; clearTimeout(t); };
  }, [customer, custOpen, stock]);

  const addLine = () => { const l = blank(); setLines((ls) => [...ls, l]); focusLine(l.key); };
  const removeLine = (key: number) => setLines((ls) => (ls.length > 1 ? ls.filter((l) => l.key !== key) : [blank()]));
  const loadProduct = async (code: string): Promise<Product | null> => { try { const r = await axApi<{ rows: Product[] }>("/products?limit=5&q=" + encodeURIComponent(code)); return r.rows.find((p) => p.code.toUpperCase() === code.toUpperCase()) || null; } catch { return null; } };

  const repeatLast = async () => {
    setErr(""); setInfo("");
    if (!customer.trim()) { setErr("Choose a customer first."); return; }
    try {
      const r = await axApi<{ order: { no: string; po: string } | null; lines: { productCode: string; qty: number }[] }>("/orders/last?customer=" + encodeURIComponent(customer.trim()));
      if (!r.order) { setInfo("No earlier order for " + customer.trim() + "."); return; }
      const ls: Line[] = await Promise.all(r.lines.map(async (l) => { const p = await loadProduct(l.productCode); return { ...blank(), code: l.productCode, product: p, qty: String(l.qty) }; }));
      setLines(ls.length ? ls : [blank()]); setInfo("Copied the lines of " + r.order.no + (r.order.po ? " (its PO was " + r.order.po + ")" : "") + ". Check the metres and set the due date.");
    } catch (e: any) { setErr(e.message); }
  };

  const parse = async () => {
    setErr(""); setInfo(""); setBusy(true);
    try {
      const r = await axApi<Parsed>("/orders/parse", send("POST", { text: paste }));
      if (r.customer) { setCustomer(r.customer); setStock(false); }
      if (r.po) setPo(r.po); if (r.due) setDue(r.due);
      const ls: Line[] = await Promise.all(r.lines.map(async (l) => { const p = l.productCode ? await loadProduct(l.productCode) : null; return { ...blank(), code: l.productCode, product: p, qty: l.qty ? String(l.qty) : "", note: "", hint: l.confidence === "guess" ? "Guessed from: " + l.raw : l.confidence === "none" ? "Not sure: " + l.raw : "", candidates: p ? undefined : l.candidates }; }));
      if (ls.length) setLines(ls); source.current = "pasted"; setParsedNote(r.note + (ls.length ? "" : " No products were recognised."));
      setPasteOpen(false);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  const save = async () => {
    setErr(""); setInfo("");
    const badKeys = new Set<number>(); const used = lines.filter((l) => l.code || l.product || l.qty);
    for (const l of used) if (!l.product || !(Number(l.qty) > 0)) badKeys.add(l.key);
    setBad(badKeys);
    if (!stock && !customer.trim()) { setErr("Choose a customer, or tick Stock order."); return; }
    if (!used.length) { setErr("Add at least one line."); return; }
    if (badKeys.size) { setErr("Every line needs a product from the list and metres above zero. Lines to fix are marked in red."); return; }
    if (due && due < todaySA() && !window.confirm("The due date is in the past. Save anyway?")) return;
    setBusy(true);
    try {
      const r = await axApi<{ id: number; no: string }>("/orders", send("POST", { customer: stock ? "" : customer.trim(), stockOrder: stock, po: po.trim(), due: due || null, notes: notes.trim(), source: source.current, lines: used.map((l) => ({ productCode: l.product!.code, qty: Number(l.qty), notes: l.note.trim() })) }));
      go("/orders/" + r.id);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };

  return (
    <div className="p-4 pb-24">
      <PageHead title="New order" sub="Pick the customer, add the products and metres, save. Press Enter in the metres box to add the next line.">
        <Btn kind="plain" onClick={() => go("/orders")}>Back to orders</Btn>
      </PageHead>
      <Notice>{err}</Notice><Notice kind="ok">{info}</Notice>
      <Card className="mb-3">
        <div className="grid gap-3 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Field label="Customer">
              <input className={inputCls} disabled={stock} value={stock ? "STOCK (make to stock)" : customer} role="combobox" aria-expanded={custOpen && custOpts.length > 0} placeholder="Start typing a name, or type a new customer" autoComplete="off"
                onChange={(e) => { setCustomer(e.target.value); setCustOpen(true); }} onFocus={() => setCustOpen(true)} onBlur={() => setTimeout(() => setCustOpen(false), 150)} />
            </Field>
            {custOpen && !stock && custOpts.length > 0 && <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded border border-gray-300 bg-white shadow-lg" role="listbox">{custOpts.map((n) => <li key={n} role="option" aria-selected={n === customer} className="cursor-pointer px-2 py-1.5 text-sm hover:bg-gray-100" onMouseDown={(e) => { e.preventDefault(); setCustomer(n); setCustOpen(false); }}>{n}</li>)}</ul>}
            {!stock && customer.trim() && custOpts.length === 0 && custOpen === false && <p className="mt-0.5 text-xs text-gray-500">If this name is not on the list it is saved as a new customer.</p>}
          </div>
          <Field label="Customer PO number"><input className={inputCls} value={po} onChange={(e) => setPo(e.target.value)} /></Field>
          <Field label="Due date"><input type="date" className={inputCls} value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={stock} onChange={(e) => setStock(e.target.checked)} /> Stock order (make to stock, no customer)</label>
          <Btn kind="plain" disabled={stock || !customer.trim()} onClick={repeatLast}>Repeat last order for this customer</Btn>
          <Btn kind="plain" onClick={() => setPasteOpen((x) => !x)}>Paste an email</Btn>
        </div>
        {pasteOpen && (
          <div className="mt-3">
            <Field label="Paste the email or the order lines here"><textarea className={inputCls + " h-32 font-mono"} value={paste} onChange={(e) => setPaste(e.target.value)} /></Field>
            <Btn className="mt-2" disabled={busy || !paste.trim()} onClick={parse}>{busy ? "Reading..." : "Fill the form from this text"}</Btn>
            <span className="ml-3 text-xs text-gray-500">Nothing is saved until you press Save order.</span>
          </div>
        )}
        {parsedNote && <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-900">{parsedNote}</p>}
      </Card>

      <Card title="Lines">
        <div className="space-y-3">
          {lines.map((l, n) => (
            <div key={l.key} className={"rounded border p-2 " + (bad.has(l.key) ? "border-red-400 bg-red-50" : "border-gray-200")}>
              <div className="grid items-end gap-2 md:grid-cols-[1.5rem_1fr_9rem_12rem_auto]">
                <div className="pb-2 text-sm text-gray-500">{n + 1}</div>
                <Field label="Product"><ProductBox id={l.key} code={l.code} product={l.product} autoFocus={n === 0} onCode={(s) => set(l.key, { code: s, product: null })} onPick={(p) => { set(l.key, { product: p, code: p.code, candidates: undefined, hint: "" }); setTimeout(() => (document.querySelector('[data-line="' + l.key + '"][data-role="qty"]') as HTMLElement | null)?.focus(), 30); }} /></Field>
                <Field label={"Quantity (" + (l.product?.unit || "m") + ")"}>
                  <input data-line={l.key} data-role="qty" type="number" min="0" step="any" inputMode="decimal" className={inputCls} value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (n === lines.length - 1) addLine(); else focusLine(lines[n + 1].key); } }} />
                </Field>
                <Field label="Note (optional)"><input className={inputCls} value={l.note} onChange={(e) => set(l.key, { note: e.target.value })} /></Field>
                <Btn kind="plain" className="mb-0.5" onClick={() => removeLine(l.key)} aria-label={"Remove line " + (n + 1)}>Remove</Btn>
              </div>
              {l.hint && <p className="mt-1 text-xs text-amber-800">{l.hint}</p>}
              {l.candidates && l.candidates.length > 0 && <div className="mt-1 flex flex-wrap gap-1 text-xs">Did you mean: {l.candidates.map((c) => <button key={c.code} type="button" className="rounded border border-gray-300 bg-white px-2 py-0.5 hover:bg-gray-50" onClick={() => set(l.key, { product: c, code: c.code, candidates: undefined, hint: "" })}>{c.code} {c.name}</button>)}</div>}
              <QuoteLine line={l} />
            </div>
          ))}
        </div>
        <Btn kind="plain" className="mt-3" onClick={addLine}>Add a line</Btn>
        <p className="mt-2 text-xs text-gray-500">Heads cannot be set on an order line: the planner chooses machines and heads. Each line becomes one job in its department's queue.</p>
      </Card>

      <Card className="mt-3"><Field label="Order note (optional)"><textarea className={inputCls + " h-16"} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} /></Field></Card>

      <div className="fixed inset-x-0 bottom-0 z-10 flex justify-end gap-2 border-t border-gray-200 bg-white p-3">
        <Btn kind="plain" onClick={() => go("/orders")}>Cancel</Btn>
        <Btn disabled={busy} onClick={save}>{busy ? "Saving..." : "Save order"}</Btn>
      </div>
    </div>
  );
}
