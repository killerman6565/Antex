import { useEffect, useState } from "react";
import { trimsApi, purchasingApi, send } from "@/lib/erpApi";
import { printTrimLabels } from "@/lib/trimForms";
import { Tile, TileGrid, PagedTiles, NumPad, ScanPanel, Step } from "@/modules/kiosk/tablet/ui";
import { Pic, Lead } from "@/modules/kiosk/tablet/pic";
import { Loading, needName } from "@/modules/kiosk/tablet/common";

// The trims store's jobs. Same rules as the fabric store tablet: one decision per screen, big buttons, a number pad for numbers, a scan for labels,
// and the person's name before anything is saved. Every flow calls the Trims or Purchasing endpoint the desk screens call; the server decides the rules.
type Say = (text: string, error?: boolean) => void;
type FlowProps = { who: string; say: Say; onExit: () => void };
const lotByCode = (code: string) => trimsApi<any>("/lots/by-barcode/" + encodeURIComponent(code.trim()));
const n3 = (n: number) => Math.round(n * 1000) / 1000;
const BackToScan = ({ onClick }: { onClick: () => void }) => <button type="button" className="h-full rounded-2xl border-4 border-gray-300 bg-white px-5 text-2xl font-semibold" onClick={onClick}><Lead>🔎 Scan another</Lead></button>;

/** A lot shown as a card: what it is, how much is left, where it is. */
function LotCard({ lot }: { lot: any }) {
  return <div className="rounded-3xl border-4 border-gray-300 bg-white p-5 text-3xl leading-snug" data-testid="lot-card">
    <b>{lot.itemName}</b><br />{lot.itemCode}{lot.colour ? " · " + lot.colour : ""}<br />
    <span className="text-5xl font-semibold tabular-nums">{lot.balance}</span> {lot.uom} left of {lot.qty}<br />
    <span className="inline-flex items-center gap-2"><Pic e="📍" className="h-7 w-7" />{lot.location || "no bin"}</span> · label {lot.barcode}<br />
    <span className="text-2xl text-gray-600">Lot {lot.lotNo} · received on {lot.grv || "no GRV"}{lot.status && lot.status !== "ok" ? " · " + lot.status : ""}</span>
  </div>;
}

// ---------------------------------------------------------------------------------------------------------------- receive against a purchase order
export function ReceiveTrimsFlow({ who, say, onExit }: FlowProps) {
  const [list, setList] = useState<any[] | null>(null); const [po, setPo] = useState<any>(null); const [qty, setQty] = useState<Record<number, string>>({});
  const [cur, setCur] = useState<any>(null); const [num, setNum] = useState(""); const [busy, setBusy] = useState(false); const [res, setRes] = useState<{ grv: string; lots: any[] } | null>(null);
  useEffect(() => { purchasingApi<any[]>("/pos?kind=trim").then((l) => setList(l.filter((p) => ["issued", "part_received"].includes(p.status)))).catch((e) => say(e.message, true)); }, []);
  const left = (l: any) => Math.max(0, n3(Number(l.qtyOrdered) - Number(l.qtyReceived)));

  if (res) return <Step title={"Received on " + res.grv} emoji="📥">
    <TileGrid cols={2}>
      <Tile emoji="🖨" label="Print the lot labels" sub={res.lots.length + " label" + (res.lots.length === 1 ? "" : "s")} tone="blue" disabled={!res.lots.length} onClick={() => { if (!printTrimLabels(res.lots)) say("The labels did not open. Allow pop-ups for this page.", true); }} />
      <Tile emoji="✅" label="Finished" tone="green" onClick={onExit} />
    </TileGrid></Step>;
  if (!list) return <Loading />;
  if (!po) return <Step title="Which purchase order?" emoji="📥" onBack={onExit}>
    <PagedTiles items={list} perPage={6} cols={2} empty="No trims are expected" render={(p) => <Tile key={p.id} emoji="🚚" label={p.vendorName || p.poNo} sub={p.poNo + " · " + p.receivedPct + "% in" + (p.due ? " · due " + p.due : "") + (p.pastDue ? " · late" : "")} small tone={p.pastDue ? "amber" : "gray"}
      onClick={async () => { try { const d = await purchasingApi<any>("/pos/" + p.id); setPo(d); setQty({}); } catch (e: any) { say(e.message, true); } }} />} />
  </Step>;
  const lines = (po.lines || []).filter((l: any) => left(l) > 0);

  if (cur) return <Step title={cur.itemName || cur.description} emoji="🧮" onBack={() => setCur(null)}>
    <NumPad value={num} onChange={setNum} label={"How many " + cur.uom + " arrived?"} hint={"Ordered " + cur.qtyOrdered + ", still to come " + left(cur)} okLabel="Next" onOk={() => { setQty({ ...qty, [cur.id]: num }); setCur(null); }} />
  </Step>;

  const counted = lines.filter((l: any) => Number(qty[l.id]) > 0);
  const save = async () => {
    if (!who) { say(needName, true); return; }
    setBusy(true);
    try {
      const r = await purchasingApi<any>("/pos/" + po.id + "/receive", send("POST", { receivedBy: who, dn: "", lines: counted.map((l: any) => ({ lineId: l.id, qty: Number(qty[l.id]) })) }));
      const lots: any[] = [];
      for (const m of r.received || []) if (m.barcode) { try { lots.push(await lotByCode(m.barcode)); } catch { /* the label can be printed later from Print labels */ } }
      setRes({ grv: r.grvNo, lots }); say(r.grvNo + " received on " + po.poNo);
    } catch (e: any) { say(e.message, true); } finally { setBusy(false); }
  };
  return <Step title={po.poNo + " · " + (po.vendorName || "delivery")} emoji="📥" onBack={() => setPo(null)}>
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="min-h-0 flex-1"><PagedTiles items={lines} perPage={4} cols={1} empty="Everything on this order has arrived" render={(l: any) =>
        <button key={l.id} type="button" data-testid={"po-line-" + l.id} onClick={() => { setCur(l); setNum(qty[l.id] || ""); }} className={"flex h-full w-full items-center justify-between rounded-2xl border-4 px-4 text-left text-xl font-semibold " + (Number(qty[l.id]) > 0 ? "border-green-600 bg-green-50" : "border-gray-300 bg-white")}>
          <span>{l.itemName || l.description}{l.colour ? " · " + l.colour : ""}<span className="block text-base font-normal text-gray-600">ordered {l.qtyOrdered} {l.uom} · still to come {left(l)}</span></span>
          <span className="text-right">{Number(qty[l.id]) > 0 ? qty[l.id] + " " + l.uom : "Touch to count"}</span></button>} /></div>
      <button type="button" disabled={!counted.length || busy} onClick={save} data-testid="trim-receive-confirm" className="h-16 w-full shrink-0 rounded-2xl border-4 border-green-700 bg-green-600 text-3xl font-semibold text-white disabled:opacity-40"><Lead className="h-8 w-8">✅ Receive what I counted</Lead></button>
    </div></Step>;
}

// ---------------------------------------------------------------------------------------------------------------- issue against a requisition
type Pick = { lotId?: number; barcode?: string; qty: string };
export function IssueTrimsFlow({ who, say, onExit }: FlowProps) {
  const [list, setList] = useState<any[] | null>(null); const [req, setReq] = useState<any>(null); const [sel, setSel] = useState<Record<number, Pick>>({}); const [line, setLine] = useState<any>(null);
  const [stage, setStage] = useState<"lot" | "scan" | "qty">("lot"); const [lot, setLot] = useState<any>(null); const [num, setNum] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { trimsApi<any[]>("/requisitions").then((l) => setList(l.filter((r) => r.status !== "closed" && r.status !== "picked"))).catch((e) => say(e.message, true)); }, []);

  if (!list) return <Loading />;
  if (!req) return <Step title="Which requisition?" emoji="📤" onBack={onExit}>
    <PagedTiles items={list} perPage={6} cols={2} empty="No requisitions are waiting" render={(r) => <Tile key={r.id} emoji="📋" label={r.orderNo || r.reqNo} sub={r.reqNo + " · " + (r.style || r.customer) + " · " + r.issuedPct + "% out"} small tone={r.status === "part" ? "blue" : "gray"}
      onClick={async () => { try { setReq(await trimsApi<any>("/requisitions/" + r.id)); setSel({}); } catch (e: any) { say(e.message, true); } }} />} />
  </Step>;

  if (line) {
    const stock = (line.lots || []) as any[]; const total = n3(stock.reduce((a, l) => a + Number(l.balance), 0));
    const choose = (l: any | null, p: Pick) => { setLot(l); const avail = l ? Number(l.balance) : total; setNum(String(n3(Math.max(0, Math.min(Number(line.outstanding), avail))))); setSel({ ...sel, [line.id]: p }); setStage("qty"); };
    if (stage === "qty") return <Step title={line.itemName} emoji="🧮" onBack={() => setStage("lot")}>
      <NumPad value={num} onChange={setNum} label={"How many " + line.uom + "?"} hint={"Still needed " + line.outstanding + (lot ? " · label " + lot.barcode + " has " + lot.balance : " · oldest lots first, " + total + " in stock")} okLabel="Next"
        onOk={() => { setSel((s) => ({ ...s, [line.id]: { ...s[line.id], qty: num } })); setLine(null); setStage("lot"); }} />
    </Step>;
    if (stage === "scan") return <Step title={"Scan the label of " + line.itemName} emoji="📷" onBack={() => setStage("lot")}>
      <ScanPanel emoji="🏷" prompt="Scan the trim label" status={msg} onScan={async (c) => {
        try { const l = await lotByCode(c); if (l.itemId !== line.itemId) { setMsg("That label is " + l.itemName + ". This needs " + line.itemName + "."); return; } if (!(l.balance > 0)) { setMsg("That lot is empty"); return; } setMsg(""); choose(l, { lotId: l.id, qty: "" }); }
        catch (e: any) { setMsg(e.message); } }} />
    </Step>;
    return <Step title={line.itemName + " · need " + line.outstanding + " " + line.uom} emoji="📤" onBack={() => setLine(null)}
      right={<button type="button" className="h-full rounded-2xl border-4 border-blue-600 bg-blue-100 px-5 text-2xl font-semibold" onClick={() => { setMsg(""); setStage("scan"); }} data-testid="trim-lot-scan"><Lead>📷 Scan</Lead></button>}>
      <PagedTiles items={[null, ...stock]} perPage={6} cols={3} render={(l: any) => l === null
        ? <Tile key="fifo" emoji="🔀" label="Oldest first" sub={total + " in stock"} tone="green" small disabled={total <= 0} onClick={() => choose(null, { qty: "" })} />
        : <Tile key={l.id} emoji="🏷" label={l.barcode} sub={l.balance + " left" + (l.location ? " · " + l.location : "")} tone="gray" small onClick={() => choose(l, { lotId: l.id, qty: "" })} />} />
    </Step>;
  }

  const issueLines = req.lines.filter((l: any) => Number(sel[l.id] && sel[l.id].qty) > 0);
  const save = async () => {
    if (!who) { say(needName, true); return; }
    setBusy(true);
    try {
      const r = await trimsApi<any>("/requisitions/" + req.id + "/issue", send("POST", { by: who, lines: issueLines.map((l: any) => ({ lineId: l.id, qty: Number(sel[l.id].qty), lotId: sel[l.id].lotId })) }));
      say(req.reqNo + " issued" + (r.status === "picked" ? ". Fully picked." : "")); onExit();
    } catch (e: any) { say(e.message, true); } finally { setBusy(false); }
  };
  return <Step title={req.reqNo + " · " + (req.orderNo || req.style)} emoji="📤" onBack={() => setReq(null)}>
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="min-h-0 flex-1"><PagedTiles items={req.lines} perPage={4} cols={1} render={(l: any) => {
        const s = sel[l.id]; const open = Number(l.outstanding) > 0;
        return <button key={l.id} type="button" disabled={!open} data-testid={"req-line-" + l.id} onClick={() => { setLine(l); setLot(null); setStage("lot"); }} className={"flex h-full w-full items-center justify-between rounded-2xl border-4 px-4 text-left text-xl font-semibold disabled:opacity-50 " + (s && Number(s.qty) > 0 ? "border-green-600 bg-green-50" : "border-gray-300 bg-white")}>
          <span>{l.itemName}<span className="block text-base font-normal text-gray-600">{l.itemCode} · asked {l.qtyRequired} · out {l.net} · still needed {l.outstanding} {l.uom}</span></span>
          <span className="text-right">{!open ? "Done" : s && Number(s.qty) > 0 ? s.qty + " " + l.uom + (s.lotId ? "" : " · oldest") : "Touch to issue"}</span></button>; }} /></div>
      <button type="button" disabled={!issueLines.length || busy} onClick={save} data-testid="trim-issue-confirm" className="h-16 w-full shrink-0 rounded-2xl border-4 border-green-700 bg-green-600 text-3xl font-semibold text-white disabled:opacity-40"><Lead className="h-8 w-8">✅ Issue these trims</Lead></button>
    </div></Step>;
}

// ---------------------------------------------------------------------------------------------------------------- return to store
const RETURN_REASONS = ["Not used", "Issued too many", "Wrong trim issued", "Job changed"];
export function ReturnTrimsFlow({ who, say, onExit }: FlowProps) {
  const [lot, setLot] = useState<any>(null); const [reqs, setReqs] = useState<any[] | null>(null); const [pick, setPick] = useState<any>(null); const [num, setNum] = useState(""); const [reason, setReason] = useState(false); const [msg, setMsg] = useState("");
  if (!lot) return <Step title="Scan the lot to return" emoji="↩" onBack={onExit}><ScanPanel emoji="🏷" prompt="Scan the trim label" status={msg} onScan={async (c) => {
    try {
      const l = await lotByCode(c); setMsg(""); setLot(l); setReqs(null);
      // Which requisitions have this trim out: only those can take a return.
      const all = (await trimsApi<any[]>("/requisitions")).filter((r) => r.status === "part" || r.status === "picked");
      const full = await Promise.all(all.slice(0, 40).map((r) => trimsApi<any>("/requisitions/" + r.id).catch(() => null)));
      const out: any[] = [];
      for (const r of full) if (r) for (const ln of r.lines) if (ln.itemId === l.itemId && ln.net > 0) out.push({ req: r, line: ln });
      setReqs(out);
    } catch (e: any) { setMsg(e.message); } }} /></Step>;
  if (!reqs) return <Loading />;
  if (!pick) return <Step title={"Which requisition is " + lot.itemName + " coming back from?"} emoji="↩" onBack={() => setLot(null)}>
    <PagedTiles items={reqs} perPage={6} cols={2} empty="No requisition has this trim out" render={(x: any) => <Tile key={x.line.id} emoji="📋" label={x.req.orderNo || x.req.reqNo} sub={x.req.reqNo + " · " + x.line.net + " " + x.line.uom + " out"} small tone="gray" onClick={() => { setPick(x); setNum(""); }} />} />
  </Step>;
  const save = async (why: string) => {
    if (!who) { say(needName, true); return; }
    try { await trimsApi("/requisitions/" + pick.req.id + "/return", send("POST", { by: who, lineId: pick.line.id, lotId: lot.id, qty: Number(num), reason: why })); say(num + " " + lot.uom + " of " + lot.itemName + " back in stock"); onExit(); }
    catch (e: any) { say(e.message, true); }
  };
  if (reason) return <Step title="Why is it coming back?" emoji="↩" onBack={() => setReason(false)}>
    <PagedTiles items={RETURN_REASONS} perPage={6} cols={2} render={(r: string) => <Tile key={r} label={r} tone="amber" onClick={() => save(r)} />} /></Step>;
  return <Step title={lot.itemName + " · " + lot.barcode} emoji="↩" onBack={() => setPick(null)}>
    <NumPad value={num} onChange={setNum} label={"How many " + lot.uom + " are coming back?"} hint={pick.line.net + " is out on " + pick.req.reqNo} okLabel="Next" onOk={() => setReason(true)} /></Step>;
}

// ---------------------------------------------------------------------------------------------------------------- stock take
export function CountTrimsFlow({ who, say, onExit }: FlowProps) {
  const [lot, setLot] = useState<any>(null); const [num, setNum] = useState(""); const [msg, setMsg] = useState("");
  if (!lot) return <Step title="Scan the lot to count" emoji="🧮" onBack={onExit}><ScanPanel emoji="🏷" prompt="Scan the trim label" status={msg} onScan={async (c) => { try { setLot(await lotByCode(c)); setNum(""); setMsg(""); } catch (e: any) { setMsg(e.message); } }} /></Step>;
  return <Step title={lot.itemName + " · " + lot.barcode} emoji="🧮" onBack={() => setLot(null)}>
    <NumPad value={num} onChange={setNum} label={"How many " + lot.uom + " are in the lot?"} hint={"The system says " + lot.balance + (lot.location ? " · " + lot.location : "")} okLabel="Save count" onOk={async () => {
      if (!who) { say(needName, true); return; }
      try { const r = await trimsApi<any>("/lots/" + lot.id + "/stocktake", send("POST", { actual: Number(num), by: who, note: "Counted on the trims tablet" })); say(lot.barcode + " counted: " + num + (r.difference ? " (" + (r.difference > 0 ? "+" : "") + r.difference + " against the system)" : " (matches)")); onExit(); }
      catch (e: any) { say(e.message, true); } }} /></Step>;
}

// ---------------------------------------------------------------------------------------------------------------- find a lot
export function FindLotFlow({ say, onExit }: { say: Say; onExit: () => void }) {
  const [lot, setLot] = useState<any>(null); const [msg, setMsg] = useState("");
  return <Step title="Scan a trim label" emoji="🔎" onBack={onExit}>
    {lot ? <div className="flex h-full flex-col gap-3"><LotCard lot={lot} /><div className="min-h-0 flex-1"><TileGrid cols={2}><Tile emoji="🔎" label="Scan another" tone="blue" onClick={() => setLot(null)} /><Tile emoji="🖨" label="Print its label" tone="gray" onClick={() => { if (!printTrimLabels([lot])) say("The label did not open. Allow pop-ups for this page.", true); }} /></TileGrid></div></div>
      : <ScanPanel emoji="🏷" prompt="Scan the trim label" status={msg} onScan={async (c) => { try { setLot(await lotByCode(c)); setMsg(""); } catch (e: any) { setMsg(e.message); } }} />}
  </Step>;
}

// ---------------------------------------------------------------------------------------------------------------- print labels
const SHEETS: ["a4" | "label-100x150" | "label-100x50", string, string][] = [["a4", "A4 sheet", "Two across, four down"], ["label-100x50", "Label printer", "100 x 50 mm"], ["label-100x150", "Label printer", "100 x 150 mm"]];
export function PrintLabelsFlow({ say, onExit }: { say: Say; onExit: () => void }) {
  const [lot, setLot] = useState<any>(null); const [scan, setScan] = useState(false); const [msg, setMsg] = useState("");
  const newest = async () => {
    try { const items = await trimsApi<any[]>("/stock"); const lots = items.flatMap((i) => i.lots as any[]).sort((a, b) => b.id - a.id); if (!lots.length) { say("There are no trim lots yet.", true); return; } setLot(lots[0]); }
    catch (e: any) { say(e.message, true); }
  };
  if (lot) return <Step title={lot.itemName + " · " + lot.barcode} emoji="🖨" onBack={() => setLot(null)}>
    <TileGrid cols={3}>{SHEETS.map(([s, label, sub]) => <Tile key={s + sub} emoji="🖨" label={label} sub={sub} tone="blue" onClick={() => { if (printTrimLabels([lot], s)) say("Label sent to print"); else say("The label did not open. Allow pop-ups for this page.", true); }} />)}</TileGrid></Step>;
  if (scan) return <Step title="Scan the trim label" emoji="🏷" onBack={() => setScan(false)}><ScanPanel emoji="🏷" prompt="Scan the trim label" status={msg} onScan={async (c) => { try { setLot(await lotByCode(c)); setMsg(""); } catch (e: any) { setMsg(e.message); } }} /></Step>;
  return <Step title="Which label?" emoji="🖨" onBack={onExit}><TileGrid cols={2}><Tile emoji="🏷" label="Scan a lot" tone="green" onClick={() => setScan(true)} /><Tile emoji="📥" label="The newest lot" sub="The last one received" tone="blue" onClick={newest} /></TileGrid></Step>;
}

// ---------------------------------------------------------------------------------------------------------------- shortages (read only)
export function ShortagesFlow({ say, onExit }: { say: Say; onExit: () => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { trimsApi<any>("/shortages?days=30").then((r) => setRows(r.rows || [])).catch((e) => { say(e.message, true); setRows([]); }); }, []);
  if (!rows) return <Loading />;
  return <Step title="What is short" emoji="⚠️" onBack={onExit}>
    <PagedTiles items={rows} perPage={5} cols={1} empty="Nothing is short for jobs due in 30 days" render={(r: any, i: number) =>
      <div key={i} data-testid="shortage-row" className={"flex h-full items-center justify-between rounded-2xl border-4 px-4 text-xl font-semibold " + (r.notOnOrder ? "border-red-300 bg-red-50" : "border-amber-300 bg-amber-50")}>
        <span>{r.item}<span className="block text-base font-normal text-gray-600">{r.orderNo} · {r.customer} · due {r.delivery}</span></span>
        <span className="text-right"><span className="text-red-700">{r.short} {r.uom} short</span><span className="block text-base font-normal text-gray-600">{r.nextDue ? "next in " + r.nextDue + " (" + r.nextPo + ")" : "not on order"}</span></span>
      </div>} />
  </Step>;
}
