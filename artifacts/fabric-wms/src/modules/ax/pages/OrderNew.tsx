import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useConfirm } from "@/components/confirm";
import { PageHead, Btn, Card, Notice, Field, inputCls } from "@/components/erp";
import { ProductBox, type Product } from "../orders/ProductBox";
import { axApi, send, useLookups, fmtNum, fmtM, fmtQty, pieceLen, minutesText, todaySA } from "../shared";
import { Advanced, useMode } from "../mode";

type Line = { key: number; code: string; product: Product | null; qty: string; note: string; group: string; hint?: string; candidates?: Product[] };
type Net = { freeM: number; fromStockM: number; toMakeM: number; away?: { place: string; metres: number }[] };
type Alias = { id: number; alias: string; productCode: string; productName: string };
type Quote = { ratePerHead: number; rateSource: string; machines: number; minutesOnOneHead: number };
type Parsed = { customer: string; po: string; due: string; lines: { raw: string; productCode: string; qty: number | null; confidence: string; candidates: Product[] }[]; note: string };

let nextKey = 1;
const blank = (): Line => ({ key: nextKey++, code: "", product: null, qty: "", note: "", group: "" });

function QuoteLine({ line }: { line: Line }) {
  const { mode } = useMode();
  const { lookups, deptName } = useLookups();
  const [quote, setQuote] = useState<Quote | null>(null); const [err, setErr] = useState(""); const [net, setNet] = useState<Net | null>(null);
  const qty = Number(line.qty); const code = line.product?.code || ""; const len = pieceLen(line.product); const metres = len ? (qty * len) / 100 : qty; // the planner and stock work in metres
  useEffect(() => {
    setQuote(null); setErr(""); setNet(null);
    if (!code || !(qty > 0)) return;
    let live = true;
    // Advanced: take the finished stock off first, then ask the planner how long the rest takes
    const t = setTimeout(async () => {
      try {
        const n = mode === "advanced" ? await axApi<Net>("/orders/stock-check?product=" + encodeURIComponent(code) + "&metres=" + metres) : null; if (live) setNet(n);
        const make = n ? n.toMakeM : metres;
        if (make > 0) { const q = await axApi<Quote>("/plan/quote?product=" + encodeURIComponent(code) + "&metres=" + make); if (live) setQuote(q); }
      } catch (e: any) { if (live) setErr(e.message); }
    }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [code, metres, qty, mode]);
  const p = line.product; if (!p) return null;
  const ms = (lookups?.machines || []).filter((m) => m.dept === p.dept && m.kind === "production");
  const down = ms.filter((m) => m.status === "down").length;
  // shortcut: earliest finish = now + one-head time shared over the working machines, ignores queue already booked, use /plan for the real answer.
  const finish = quote && quote.machines > 0 ? new Date(Date.now() + (quote.minutesOnOneHead / quote.machines) * 60000) : null;
  const when = (d: Date) => d.toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", weekday: "short", day: "2-digit", month: "short" });
  return (
    <div className="mt-1 rounded bg-gray-50 px-2 py-1 text-xs text-gray-600">
      {net ? <div className="mb-1 rounded bg-blue-50 px-2 py-1 text-sm text-blue-900" data-testid="net-quote">{fmtQty(net.fromStockM, len)} already in stock{net.toMakeM > 0 ? ", so only " + fmtQty(net.toMakeM, len) + " to make" : ", so nothing needs making"}, earliest delivery, if every machine is free, {net.toMakeM > 0 ? (finish ? when(new Date(finish.getTime() + 86400000)) + " (est.)" : "being worked out") : "as soon as it is loaded: " + when(new Date())}.{net.away?.length ? " Also " + net.away.map((w) => fmtQty(w.metres, len) + " in " + w.place).join(" and ") + ", which is not counted above." : ""}</div> : null}
      {len && qty > 0 ? fmtM(metres) + " of cord for " + fmtNum(qty) + " pieces of " + len + " cm. " : ""}{deptName(p.dept)}, {ms.length} machine{ms.length === 1 ? "" : "s"}{down ? " (" + down + " down)" : ""}{p.packaging ? ", packed in " + p.packaging : ""}.
      {err ? <span className="ml-1 text-red-700">{err}</span> : quote ? <span className="ml-1">Speed {fmtNum(quote.ratePerHead, 2)} m/min a head{quote.rateSource && quote.rateSource !== "measured" ? " (est.)" : ""}. {minutesText(quote.minutesOnOneHead)} on one head{quote.machines > 1 ? ", about " + minutesText(quote.minutesOnOneHead / quote.machines) + " across " + quote.machines + " machines" : ""}.{finish ? " Earliest finish about " + finish.toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) + " (est.)." : ""}</span> : net && net.toMakeM === 0 ? null : qty > 0 ? <span className="ml-1">Working out the time...</span> : <span className="ml-1">Enter the metres for a time estimate.</span>}
    </div>
  );
}

export default function OrderNew(_p: any) {
  const [, go] = useLocation(); const { ask: sure, dialog } = useConfirm();
  const [stock, setStock] = useState(false);
  const [customer, setCustomer] = useState(""); const [custOpts, setCustOpts] = useState<string[]>([]); const [custOpen, setCustOpen] = useState(false);
  const [po, setPo] = useState(""); const [due, setDue] = useState(""); const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>(() => [blank()]);
  const [pasteOpen, setPasteOpen] = useState(false); const [paste, setPaste] = useState(""); const [parsedNote, setParsedNote] = useState("");
  const [err, setErr] = useState(""); const [info, setInfo] = useState(""); const [busy, setBusy] = useState(false); const [bad, setBad] = useState<Set<number>>(new Set());
  const source = useRef<"back_office" | "pasted">("back_office");
  const { mode } = useMode(); const adv = mode === "advanced";
  const inboxId = useRef<number>(Number(new URLSearchParams(window.location.search).get("inbox")) || 0);
  const { deptName } = useLookups(); const [last, setLast] = useState<{ no: string; createdAt: string } | null>(null); const [usual, setUsual] = useState<{ productCode: string; productName: string; dept: string; orders: number; typicalQty: number }[]>([]); const [usualOpen, setUsualOpen] = useState(false);
  const [inboxNote, setInboxNote] = useState(""); const [files, setFiles] = useState<File[]>([]); const [aliases, setAliases] = useState<Alias[]>([]); const [newAlias, setNewAlias] = useState("");
  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const focusLine = (key: number) => setTimeout(() => (document.querySelector('[data-line="' + key + '"][data-role="product"]') as HTMLElement | null)?.focus(), 30);

  useEffect(() => {
    if (!custOpen || stock) return; let live = true;
    const t = setTimeout(() => axApi<{ name: string }[]>("/customers?limit=12&q=" + encodeURIComponent(customer.trim())).then((r) => { if (live) setCustOpts(r.map((c) => c.name)); }).catch(() => {}), 200);
    return () => { live = false; clearTimeout(t); };
  }, [customer, custOpen, stock]);

  // what this customer ordered last and most often: shown under the name and behind the Usual products button
  useEffect(() => {
    setLast(null); setUsual([]); const c = customer.trim(); if (stock || !c) return; let live = true;
    const t = setTimeout(() => {
      axApi<{ order: { no: string; createdAt: string } | null }>("/orders/last?customer=" + encodeURIComponent(c)).then((r) => { if (live) setLast(r.order); }).catch(() => {});
      axApi<typeof usual>("/orders/usual?customer=" + encodeURIComponent(c)).then((r) => { if (live) setUsual(r); }).catch(() => {});
    }, 400);
    return () => { live = false; clearTimeout(t); };
  }, [customer, stock]);
  const addUsual = async (u: (typeof usual)[number]) => { const p = await loadProduct(u.productCode); const l: Line = { ...blank(), code: u.productCode, product: p, qty: u.typicalQty ? String(u.typicalQty) : "" }; setLines((ls) => (ls.length === 1 && !ls[0].code && !ls[0].qty ? [l] : [...ls, l])); };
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

  const fillFrom = async (r: Parsed) => {
    if (r.customer) { setCustomer(r.customer); setStock(false); }
    if (r.po) setPo(r.po); if (r.due) setDue(r.due);
    const ls: Line[] = await Promise.all(r.lines.map(async (l) => { const p = l.productCode ? await loadProduct(l.productCode) : null; return { ...blank(), code: l.productCode, product: p, qty: l.qty ? String(l.qty) : "", hint: l.confidence === "guess" ? "Guessed from: " + l.raw : l.confidence === "none" ? "Not sure: " + l.raw : "", candidates: p ? undefined : l.candidates }; }));
    if (ls.length) setLines(ls); source.current = "pasted"; setParsedNote(r.note + (ls.length ? "" : " No products were recognised."));
  };
  // /orders/new?inbox=ID fills the form from that inbox request; saving marks it as made into an order
  useEffect(() => {
    const id = inboxId.current; if (!id) return;
    axApi<{ subject: string; from: string; status: string; parsed: Parsed | null; duplicates?: { kind: string; no: string }[] }>("/inbox/" + id).then(async (i) => {
      if (i.status !== "new") { setErr("That request was already handled."); inboxId.current = 0; return; }
      setInboxNote("From the inbox: " + (i.subject || "(no subject)") + (i.from ? " (" + i.from + ")" : "") + "." + (i.duplicates && i.duplicates.length ? " Same customer and PO as " + i.duplicates.map((d) => d.no).join(", ") + ": check it is not a duplicate." : ""));
      if (i.parsed) await fillFrom(i.parsed);
    }).catch((e) => { setErr(e.message); inboxId.current = 0; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const loadAliases = () => { if (!customer.trim() || stock) { setAliases([]); return; } axApi<Alias[]>("/orders/aliases?customer=" + encodeURIComponent(customer.trim())).then(setAliases).catch(() => setAliases([])); };
  useEffect(() => { if (!adv) return; const t = setTimeout(loadAliases, 400); return () => clearTimeout(t); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer, stock, adv]);
  const addAlias = async (l: Line) => {
    if (!l.product || !newAlias.trim()) { setErr("Pick the product on a line and type the customer's code."); return; }
    try { await axApi("/orders/aliases", send("POST", { customer: customer.trim(), productCode: l.product.code, alias: newAlias.trim() })); setNewAlias(""); setInfo("Saved. Next time " + customer.trim() + " can use that code."); loadAliases(); } catch (e: any) { setErr(e.message); }
  };
  const groupSame = () => setLines((ls) => ls.map((l) => (l.product && ls.filter((x) => x.product?.code === l.product!.code).length > 1 ? { ...l, group: "G-" + l.product.code } : l)));
  const pickFiles = (fl: FileList | null) => { const a = Array.from(fl || []); const big = a.find((f) => f.size > 1_500_000); if (big) { setErr(big.name + " is too big (1.5 MB at most)."); return; } setFiles((x) => [...x, ...a]); };
  const b64 = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(new Error("Could not read " + f.name)); r.readAsDataURL(f); });

  const parse = async () => {
    setErr(""); setInfo(""); setBusy(true);
    try {
      const r = await axApi<Parsed>("/orders/parse", send("POST", { text: paste }));
      await fillFrom(r); setPasteOpen(false);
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
    if (due && due < todaySA() && !(await sure({ title: "The due date is in the past", body: "Save the order anyway?", confirm: "Save anyway", cancel: "Change the date" }))) return;
    setBusy(true);
    let again = false;
    if (!stock && po.trim()) { try { const d = await axApi<{ no: string }[]>("/orders/duplicate?customer=" + encodeURIComponent(customer.trim()) + "&po=" + encodeURIComponent(po.trim())); if (d.length && !(await sure({ title: "This PO number is already on an order", body: "Customer and PO match " + d.map((x) => x.no).join(", ") + ". Save another one anyway?", confirm: "Save another", cancel: "Do not save" }))) { setBusy(false); return; } if (d.length) again = true; } catch { /* the check is a help, not a gate: the server asks too */ } }
    try {
      const r = await axApi<{ id: number; no: string }>("/orders", send("POST", { confirmDuplicatePo: again, customer: stock ? "" : customer.trim(), stockOrder: stock, po: po.trim(), due: due || null, notes: notes.trim(), source: source.current, lines: used.map((l) => ({ productCode: l.product!.code, qty: Number(l.qty), notes: l.note.trim(), groupTag: l.group.trim(), customerCode: l.product!.alias || "" })) }));
      let left = "";
      if (inboxId.current) { try { await axApi("/inbox/" + inboxId.current + "/converted", send("POST", { orderId: r.id })); } catch (e: any) { left += " The inbox request could not be marked as done: " + e.message; } }
      for (const f of files) { try { await axApi("/orders/" + r.id + "/files", send("POST", { name: f.name, mime: f.type, data: await b64(f) })); } catch (e: any) { left += " " + f.name + " was not attached: " + e.message; } }
      if (left) { setErr("Order " + r.no + " is saved." + left); setBusy(false); setTimeout(() => go("/orders/" + r.id), 2500); return; }
      go("/orders/" + r.id);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };

  const used = lines.filter((l) => l.product && Number(l.qty) > 0); const perDept = new Map<string, number>(); for (const l of used) perDept.set(l.product!.dept, (perDept.get(l.product!.dept) || 0) + 1);
  const inMetres = used.filter((l) => !pieceLen(l.product)), inPieces = used.filter((l) => pieceLen(l.product)); // metres and pieces are never added together
  const total = [inMetres.length ? fmtNum(inMetres.reduce((t, l) => t + Number(l.qty), 0)) + " m" : "", inPieces.length ? fmtNum(inPieces.reduce((t, l) => t + Number(l.qty), 0)) + " pieces" : ""].filter(Boolean).join(" and ");
  const summary = used.length ? used.length + (used.length === 1 ? " line: " : " lines: ") + [...perDept].map(([d, n]) => n + " to " + deptName(d)).join(", ") + ". Total " + total + "." : "Add a product and its quantity.";
  return (
    <div className="p-4 pb-24">
      <PageHead title="New order" sub="Pick the customer, add the products and metres, then send it to the departments. Press Enter in the metres box to add the next line.">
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
            {!stock && last && <p className="mt-0.5 text-xs text-gray-600">Last order {last.no}, {new Date(last.createdAt).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })}</p>}
            {!stock && customer.trim() && custOpts.length === 0 && custOpen === false && !last && <p className="mt-0.5 text-xs text-gray-500">If this name is not on the list it is saved as a new customer.</p>}
          </div>
          <Field label="Customer PO number"><input className={inputCls} value={po} onChange={(e) => setPo(e.target.value)} /></Field>
          <Field label="Due date"><input type="date" className={inputCls} value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={stock} onChange={(e) => setStock(e.target.checked)} /> Stock order (make to stock, no customer)</label>
          <Btn kind="plain" disabled={stock || !customer.trim()} onClick={repeatLast}>Repeat last order</Btn>
          <Btn kind="plain" onClick={() => setPasteOpen((x) => !x)}>Paste from email or Excel</Btn>
          <Btn kind="plain" disabled={stock || !usual.length} onClick={() => setUsualOpen((x) => !x)}>Customer's usual products{usual.length ? " (" + usual.length + ")" : ""}</Btn>
        </div>
        {pasteOpen && (
          <div className="mt-3">
            <Field label="Paste the email, or copy the cells from Excel, here"><textarea className={inputCls + " h-32 font-mono"} value={paste} onChange={(e) => setPaste(e.target.value)} /></Field>
            <Btn className="mt-2" disabled={busy || !paste.trim()} onClick={parse}>{busy ? "Reading..." : "Fill the form from this text"}</Btn>
            <span className="ml-3 text-xs text-gray-500">Nothing is saved until you press Save order.</span>
          </div>
        )}
        {usualOpen && usual.length > 0 && <div className="mt-3 flex flex-wrap gap-2" aria-label="Usual products">{usual.map((u) => <button key={u.productCode} type="button" onClick={() => void addUsual(u)} className="rounded-full border border-green-700 bg-white px-3 py-1.5 text-sm text-green-900 hover:bg-green-50"><b>{u.productCode}</b> {u.productName}<span className="ml-1 text-xs text-gray-500">{u.orders}x, usually {fmtNum(u.typicalQty)} m</span></button>)}</div>}
        {inboxNote && <p className="mt-2 rounded bg-blue-50 p-2 text-sm text-blue-900">{inboxNote}</p>}
        {parsedNote && <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-900">{parsedNote}</p>}
      </Card>

      <Card title="Lines">
        <div className="hidden grid-cols-[1.5rem_minmax(11rem,1.3fr)_1.5fr_8rem_9rem_7rem_auto] gap-2 px-2 pb-1 text-xs font-semibold text-gray-600 lg:grid"><span /><span>Product</span><span>Description</span><span>Metres</span><span>Packaging</span><span>Department</span><span className="w-[5.5rem]" /></div>
        <div className="space-y-3">
          {lines.map((l, n) => (
            <div key={l.key} className={"rounded border p-2 " + (bad.has(l.key) ? "border-red-400 bg-red-50" : "border-gray-200")}>
              <div className="grid items-center gap-2 lg:grid-cols-[1.5rem_minmax(11rem,1.3fr)_1.5fr_8rem_9rem_7rem_auto]">
                <div className="pb-2 text-sm text-gray-500">{n + 1}</div>
                <div aria-label="Product"><ProductBox customer={adv && !stock ? customer.trim() : undefined} id={l.key} code={l.code} product={l.product} autoFocus={n === 0} onCode={(s) => set(l.key, { code: s, product: null })} onPick={(p) => { set(l.key, { product: p, code: p.code, candidates: undefined, hint: "" }); setTimeout(() => (document.querySelector('[data-line="' + l.key + '"][data-role="qty"]') as HTMLElement | null)?.focus(), 30); }} /></div>
                <div className="truncate text-sm text-gray-800">{l.product?.name || <span className="text-muted-foreground">Pick a product</span>}</div>
                <div>
                  <input data-line={l.key} data-role="qty" type="number" min="0" step="any" inputMode="decimal" className={inputCls} value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (n === lines.length - 1) addLine(); else focusLine(lines[n + 1].key); } }} aria-label={"Quantity (" + (pieceLen(l.product) ? "pieces" : "m") + ")"} placeholder={pieceLen(l.product) ? "pieces" : "metres"} />
                </div>
                <div className="truncate text-sm text-gray-700">{l.product?.packaging || ""}</div>
                <div>{l.product ? <span className="inline-block rounded-md bg-green-100 px-2 py-1 text-xs font-semibold text-green-900">{deptName(l.product.dept)}</span> : null}</div>
                <Btn kind="plain" onClick={() => removeLine(l.key)} aria-label={"Remove line " + (n + 1)}>Remove</Btn>
              </div>
              {l.hint && <p className="mt-1 text-xs text-amber-800">{l.hint}</p>}
              {l.candidates && l.candidates.length > 0 && <div className="mt-1 flex flex-wrap gap-1 text-xs">Did you mean: {l.candidates.map((c) => <button key={c.code} type="button" className="rounded border border-gray-300 bg-white px-2 py-0.5 hover:bg-gray-50" onClick={() => set(l.key, { product: c, code: c.code, candidates: undefined, hint: "" })}>{c.code} {c.name}</button>)}</div>}
              <Advanced><input className={inputCls + " mt-2"} placeholder="Note for this line (optional)" aria-label="Note for this line" value={l.note} onChange={(e) => set(l.key, { note: e.target.value })} /></Advanced>
              <QuoteLine line={l} />
              <Advanced><div className="mt-2 grid items-end gap-2 sm:grid-cols-[14rem_auto]"><Field label="Run together with other lines (group tag, optional)"><input className={inputCls} maxLength={30} value={l.group} placeholder="e.g. SETUP-A" onChange={(e) => set(l.key, { group: e.target.value })} /></Field>{customer.trim() && l.product ? <span className="mb-2 text-xs text-gray-500">Customer codes on file for {l.product.code}: {aliases.filter((a) => a.productCode === l.product!.code).map((a) => a.alias).join(", ") || "none"}</span> : null}</div></Advanced>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2"><Btn kind="plain" onClick={addLine}>Add a line</Btn><Advanced><Btn kind="plain" onClick={groupSame}>Group lines of the same product</Btn></Advanced></div>
        <Advanced><p className="mt-2 text-xs text-gray-500">A group tag is kept on the lines and on their jobs so the planner can run lines of the same product and set-up together. The planning board does not group by it yet.</p></Advanced>
        <p className="mt-2 text-xs text-gray-500">Heads cannot be set on an order line: the planner chooses machines and heads. Each line becomes one job in its department's queue.</p>
      </Card>

      <Advanced>
        {customer.trim() && !stock ? <Card title={"Customer's own product codes for " + customer.trim()} className="mt-3">
          <p className="mb-2 text-xs text-gray-600">Their code is searched when you type in a product box, and is printed on labels and delivery notes. To add one: pick the product on a line, type their code, press Save code.</p>
          <div className="flex flex-wrap items-end gap-2"><Field label="Their code"><input className={inputCls} value={newAlias} onChange={(e) => setNewAlias(e.target.value)} /></Field>{lines.filter((l) => l.product).slice(0, 1).map((l) => <Btn key={l.key} kind="plain" onClick={() => void addAlias(l)}>Save code for {l.product!.code}</Btn>)}</div>
          {aliases.length ? <ul className="mt-2 text-sm">{aliases.map((a) => <li key={a.id} className="flex items-center gap-3"><b>{a.alias}</b> is {a.productCode} <span className="text-gray-500">{a.productName}</span><button type="button" className="text-xs text-red-700 underline" onClick={async () => { try { await axApi("/orders/aliases/" + a.id, send("DELETE")); loadAliases(); } catch (e: any) { setErr(e.message); } }}>Remove</button></li>)}</ul> : null}
        </Card> : null}
        <Card title="Customer PO and other files" className="mt-3">
          <label className="text-sm">Attach the PO or any file (1.5 MB each at most)<input type="file" multiple className="mt-1 block text-sm" onChange={(e) => { pickFiles(e.target.files); e.target.value = ""; }} /></label>
          {files.length ? <ul className="mt-2 text-sm">{files.map((f, i) => <li key={i}>{f.name} <button type="button" className="text-xs text-red-700 underline" onClick={() => setFiles(files.filter((_, j) => j !== i))}>Remove</button></li>)}</ul> : null}
        </Card>
      </Advanced>
      <Card className="mt-3"><Field label="Order note (optional)"><textarea className={inputCls + " h-16"} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} /></Field></Card>

      <div className="fixed inset-x-0 bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t border-gray-200 bg-white p-3">
        <p className="mr-auto text-sm font-medium text-gray-800" data-testid="order-summary">{summary}</p>
        <Btn kind="plain" onClick={() => go("/orders")}>Cancel</Btn>
        <Btn disabled={busy} onClick={save}>{busy ? "Saving..." : "Send to departments"}</Btn>
      </div>
    </div>
  );
}
