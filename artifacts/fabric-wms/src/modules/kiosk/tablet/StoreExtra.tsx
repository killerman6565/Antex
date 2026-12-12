import { useEffect, useState } from "react";
import { rollIdFromScan } from "@/lib/code128";
import { loadLabelSize, printLabels } from "@/lib/rollLabel";
import { buildBinCards, printCards } from "@/pages/bin-cards";
import { RollLabelsDialog } from "@/components/roll-labels-dialog";
import { useLang } from "@/lib/i18n";
import { call, j, BinPicker, ReceiveFlow, expectedOnly } from "@/modules/kiosk/tablet/StoreFlows";
import { Tile, TileGrid, PagedTiles, NumPad, ScanPanel, Step } from "@/modules/kiosk/tablet/ui";
import { Loading, needName } from "@/modules/kiosk/tablet/common";

// The fabric store's other jobs: return a roll, print labels, and see which deliveries are due. Same rules as the other tablets: one decision per screen, big buttons.
type Say = (text: string, error?: boolean) => void;

const scanRoll = (c: string) => call<any>("/api/rolls/" + encodeURIComponent(rollIdFromScan(c) || c));

/** Prints the roll labels through the same helper the Stock page uses (the saved label size). Returns false when the browser blocked the print window. */
export function printRollLabels(rolls: any[]): boolean { return printLabels(rolls, loadLabelSize()); }

// ---------------------------------------------------------------------------------------------------------------- return a roll
// The reasons are the exact words the server knows. The three quality ones are written off (a flaw or shade problem also makes a quarantine roll); anything else puts the metres back on the roll.
const REASONS: { value: string; label: string; sub: string; emoji: string; tone: "green" | "red" | "amber" | "blue" }[] = [
  { value: "Return to stock", label: "Back to stock", sub: "Balance given back", emoji: "↩", tone: "green" },
  { value: "Fabric Flaw", label: "Fabric flaw", sub: "To quarantine", emoji: "⚠", tone: "red" },
  { value: "Shading Issue", label: "Shading issue", sub: "To quarantine", emoji: "🎨", tone: "amber" },
  { value: "Remnant", label: "Remnant", sub: "Written off as a remnant", emoji: "✂", tone: "blue" },
];

/** Pass `initial` (a roll already found) to skip the scan; the flow then closes after the return. */
export function ReturnFlow({ who, say, onExit, initial }: { who: string; say: Say; onExit: () => void; initial?: any }) {
  const [roll, setRoll] = useState<any>(initial || null); const [reason, setReason] = useState<(typeof REASONS)[number] | null>(null); const [num, setNum] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  if (!roll) return <Step title="Scan the roll to return" emoji="↩" onBack={onExit}><ScanPanel emoji="🧵" prompt="Scan the roll" status={msg} onScan={async (c) => {
    try { setRoll(await scanRoll(c)); setNum(""); setMsg(""); } catch { setMsg("No roll for that code"); } }} /></Step>;
  if (!reason) return <Step title={roll.rollId + " · why is it coming back?"} emoji="↩" onBack={() => (initial ? onExit() : setRoll(null))}>
    <TileGrid cols={2}>{REASONS.map((r) => <Tile key={r.value} emoji={r.emoji} label={r.label} sub={r.sub} tone={r.tone} onClick={() => { setReason(r); setNum(""); }} />)}</TileGrid></Step>;
  const quality = reason.value !== "Return to stock";
  return <Step title={roll.rollId + " · " + reason.label} emoji={reason.emoji} onBack={() => setReason(null)}>
    <NumPad decimal max={7} value={num} onChange={setNum} label="Metres" hint={"On the roll now: " + roll.remain + " m of " + roll.len + " m"} okLabel="Save" okDisabled={busy} onOk={async () => {
      if (!who) { say(needName, true); return; }
      const qty = Number(num);
      if (!(qty > 0)) { say("Put in how many metres.", true); return; }
      if (quality && qty > Number(roll.remain) + 0.005) { say("Only " + roll.remain + " m is left on " + roll.rollId + ".", true); return; }
      if (!quality && Number(roll.remain) + qty > Number(roll.len) + 0.005) { say("That would put the roll above its " + roll.len + " m.", true); return; }
      setBusy(true);
      try {
        const back = await call<any>("/api/rolls/" + encodeURIComponent(roll.id) + "/return", j("POST", { qty, operator: who, reason: reason.value, notes: "Returned on the store tablet" }));
        say(quality ? roll.rollId + ": " + qty + " m written off (" + reason.label.toLowerCase() + ")" + (reason.value === "Remnant" ? "" : ", in quarantine") : roll.rollId + ": " + qty + " m back on the roll (" + back.remain + " m now)");
        if (initial) onExit(); else { setRoll(null); setReason(null); setNum(""); }
      } catch (e: any) { say(e.message, true); } finally { setBusy(false); }
    }} /></Step>;
}

// ---------------------------------------------------------------------------------------------------------------- print labels
// Every way of choosing rolls ends in the same print window as the web app (RollLabelsDialog), so many rolls print in one go: a whole delivery, a whole lot, everything in stock, or the rolls scanned one by one.
export function LabelsFlow({ say, onExit }: { say: Say; onExit: () => void }) {
  const { t } = useLang();
  const [stage, setStage] = useState<"pick" | "roll" | "recent" | "lots" | "stock" | "scan" | "bins" | "oneBin">("pick");
  const [recent, setRecent] = useState<any[] | null>(null); const [stockRolls, setStockRolls] = useState<any[] | null>(null); const [scanned, setScanned] = useState<any[]>([]); const [msg, setMsg] = useState("");
  const [chosen, setChosen] = useState<Record<string, boolean>>({}); const [show, setShow] = useState<{ rolls: any[]; title: string } | null>(null);
  const byRoll = (a: any, b: any) => String(a.rollId).localeCompare(String(b.rollId));
  useEffect(() => {
    if (stage !== "recent") return;
    Promise.all([call<any[]>("/api/receivings"), call<any[]>("/api/rolls")]).then(([recs, rolls]) => {
      const by = new Map<string, any[]>(); for (const r of rolls) if (r.receivingId != null && r.receivingId !== "") { const k = String(r.receivingId); by.set(k, [...(by.get(k) || []), r]); }
      setRecent(recs.slice(0, 18).map((rc) => ({ ...rc, _rolls: (by.get(String(rc.id)) || []).sort(byRoll) })));
    }).catch((e) => say(e.message, true));
  }, [stage]);
  useEffect(() => {
    if (stage !== "lots" && stage !== "stock") return;
    call<any[]>("/api/rolls").then((rolls) => setStockRolls((Array.isArray(rolls) ? rolls : []).filter((r) => Number(r.remain) > 0).sort(byRoll))).catch((e) => { setStockRolls([]); say(e.message, true); });
  }, [stage]);
  const back = () => { if (stage === "pick") onExit(); else if (stage === "recent" || stage === "scan" || stage === "lots" || stage === "stock") setStage("roll"); else if (stage === "oneBin") setStage("bins"); else setStage("pick"); };
  const open = (rolls: any[], title: string) => setShow({ rolls, title });
  const dialog = show ? <RollLabelsDialog rolls={show.rolls} title={show.title} onClose={() => setShow(null)} /> : null;
  const plural = (n: number) => n + " roll" + (n === 1 ? "" : "s");

  const body = (() => {
    if (stage === "pick") return <Step title="Print labels" emoji="🖨" onBack={onExit}>
      <TileGrid cols={2}>
        <Tile emoji="🏷" label="Roll labels" sub="Heat transfer labels" tone="green" onClick={() => setStage("roll")} />
        <Tile emoji="📍" label="Bin labels" sub="Bin stock cards" tone="blue" onClick={() => setStage("bins")} />
      </TileGrid></Step>;

    if (stage === "roll") return <Step title="Which rolls?" emoji="🏷" onBack={back}>
      <TileGrid cols={2}>
        <Tile emoji="📥" label="A delivery" sub="All its rolls" tone="green" onClick={() => { setRecent(null); setStage("recent"); }} />
        <Tile emoji="🏷" label="A dye lot" sub="All rolls of one lot" tone="green" onClick={() => { setStockRolls(null); setStage("lots"); }} />
        <Tile emoji="📚" label="Pick from stock" sub="Select many, or all" tone="blue" onClick={() => { setStockRolls(null); setChosen({}); setStage("stock"); }} />
        <Tile emoji="🔫" label="Scan rolls" sub="One after another" tone="blue" onClick={() => { setScanned([]); setMsg(""); setStage("scan"); }} />
      </TileGrid></Step>;

    if (stage === "recent") {
      if (!recent) return <Step title="Which delivery?" emoji="📥" onBack={back}><Loading /></Step>;
      return <Step title="Which delivery?" emoji="📥" onBack={back}>
        <PagedTiles items={recent} perPage={6} cols={2} empty="No deliveries received yet" render={(rc) => <Tile key={rc.id} emoji="🚚" small tone={rc._rolls.length ? "gray" : "amber"} disabled={!rc._rolls.length}
          label={rc.supplier || rc.dn || "Delivery"} sub={[rc.dn, rc.date, plural(rc._rolls.length)].filter(Boolean).join(" · ")}
          onClick={() => open(rc._rolls, (rc.supplier || "Delivery") + " labels")} />} /></Step>;
    }

    if (stage === "lots") {
      if (!stockRolls) return <Step title="Which dye lot?" emoji="🏷" onBack={back}><Loading /></Step>;
      const groups = new Map<string, any[]>(); for (const r of stockRolls) { const k = String(r.type) + "||" + String(r.colour || ""); groups.set(k, [...(groups.get(k) || []), r]); }
      return <Step title="Which dye lot?" emoji="🏷" onBack={back}>
        <PagedTiles items={Array.from(groups.values())} perPage={8} cols={2} empty="No rolls in stock" render={(g) => <Tile key={g[0].type + g[0].colour} emoji="🏷" small tone="gray" label={g[0].type} sub={[g[0].colour ? "lot " + g[0].colour : "no lot", plural(g.length)].join(" · ")}
          onClick={() => open(g, g[0].type + (g[0].colour ? " lot " + g[0].colour : "") + " labels")} />} /></Step>;
    }

    if (stage === "stock") {
      if (!stockRolls) return <Step title="Pick the rolls" emoji="📚" onBack={back}><Loading /></Step>;
      const picked = stockRolls.filter((r) => chosen[r.id]); const allOn = picked.length === stockRolls.length && stockRolls.length > 0;
      return <Step title={t("Pick the rolls") + " (" + picked.length + " / " + stockRolls.length + ")"} emoji="📚" onBack={back}>
        <div className="flex h-full min-h-0 flex-col gap-2">
          <div className="grid h-16 shrink-0 grid-cols-3 gap-2">
            <Tile emoji="✅" label={allOn ? "Clear all" : "Select all"} small tone="blue" disabled={!stockRolls.length} onClick={() => setChosen(allOn ? {} : Object.fromEntries(stockRolls.map((r) => [r.id, true])))} />
            <Tile emoji="↩" label="Clear" small tone="gray" disabled={!picked.length} onClick={() => setChosen({})} />
            <Tile emoji="🖨" label="Print the labels" sub={plural(picked.length)} small tone="green" disabled={!picked.length} onClick={() => open(picked, "Roll labels")} />
          </div>
          <div className="min-h-0 flex-1"><PagedTiles items={stockRolls} perPage={8} cols={2} empty="No rolls in stock" render={(r) => <Tile key={r.id} emoji={chosen[r.id] ? "✅" : "🧵"} small tone={chosen[r.id] ? "green" : "gray"} label={r.rollId} sub={r.type + (r.colour ? " · lot " + r.colour : "")} onClick={() => setChosen((c) => ({ ...c, [r.id]: !c[r.id] }))} />} /></div>
        </div></Step>;
    }

    if (stage === "scan") return <Step title="Scan the rolls to print" emoji="🔫" onBack={back}>
      <div className="grid h-full min-h-0 grid-cols-[2fr_1fr] gap-3">
        <ScanPanel emoji="🧵" continuous status={msg} prompt="Scan each roll label" onScan={async (c) => {
          try { const r = await scanRoll(c); if (scanned.some((x) => x.id === r.id)) { setMsg(r.rollId + " is already in the list"); return; } setScanned((l) => [...l, r]); setMsg(r.rollId + " added"); } catch { setMsg("No roll for that code"); } }} />
        <div className="flex min-h-0 flex-col gap-3">
          <div className="shrink-0 rounded-2xl border-4 border-gray-300 bg-white p-4 text-center"><div className="text-lg text-gray-600">{t("Labels to print")}</div><div className="text-5xl font-semibold tabular-nums" data-testid="labels-count">{scanned.length}</div><div className="truncate text-base text-gray-600">{scanned.slice(-2).map((r) => r.rollId).join(", ")}</div></div>
          <div className="min-h-0 flex-1"><TileGrid cols={1}>
            <Tile emoji="↩" label="Take last one off" tone="gray" small disabled={!scanned.length} onClick={() => setScanned(scanned.slice(0, -1))} />
            <Tile emoji="🖨" label="Print the labels" tone="green" disabled={!scanned.length} onClick={() => open(scanned, "Roll labels")} />
          </TileGrid></div>
        </div>
      </div></Step>;

    if (stage === "oneBin") return <Step title="Which bin?" emoji="📍" onBack={back}>
      <BinPicker onPick={async (name) => {
        try { const [b, rolls] = await Promise.all([call<any>("/api/bins"), call<any[]>("/api/rolls")]); const cards = buildBinCards(b.bins || [], rolls).filter((c) => c.name === name); if (!cards.length) { say("No bin called " + name + " to print", true); return; } printCards(cards); say("Bin card for " + name + " sent to the printer"); }
        catch (e: any) { say(e.message, true); } }} /></Step>;

    // bins
    return <Step title="Bin labels" emoji="📍" onBack={back}>
      <TileGrid cols={2}>
        <Tile emoji="📦" label="All bins with stock" sub="One card for each" tone="green" onClick={async () => {
          try { const [b, rolls] = await Promise.all([call<any>("/api/bins"), call<any[]>("/api/rolls")]); const cards = buildBinCards(b.bins || [], rolls).filter((c) => c.rolls > 0 || c.old.length > 0); if (!cards.length) { say("No bins have stock", true); return; } printCards(cards); say(cards.length + " bin card" + (cards.length === 1 ? "" : "s") + " sent to the printer"); }
          catch (e: any) { say(e.message, true); } }} />
        <Tile emoji="📍" label="One bin" sub="Scan it or pick it" tone="blue" onClick={() => setStage("oneBin")} />
      </TileGrid></Step>;
  })();
  return <>{body}{dialog}</>;
}

// ---------------------------------------------------------------------------------------------------------------- deliveries due
const dueTime = (s: any): number => { const v = String(s || ""); const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(v); const t = m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime() : Date.parse(v); return isNaN(t) ? Infinity : t; };

/** What is expected: every EXPECTED delivery, soonest first. Touching one goes straight to receiving it. */
export function DueFlow({ who, say, onExit }: { who: string; say: Say; onExit: () => void }) {
  const [list, setList] = useState<any[] | null>(null); const [sel, setSel] = useState<any>(null); const [n, setN] = useState(0);
  useEffect(() => { call<any>("/api/deliveries").then((l) => setList(expectedOnly(l).sort((a, b) => dueTime(a.expectedDate) - dueTime(b.expectedDate)))).catch((e) => { say(e.message, true); setList([]); }); }, [n]);
  if (sel) return <ReceiveFlow who={who} say={say} initial={sel} onExit={() => { setSel(null); setN(n + 1); setList(null); }} />;
  if (!list) return <Step title="Deliveries due" emoji="📅" onBack={onExit}><Loading /></Step>;
  const today = new Date().setHours(0, 0, 0, 0);
  return <Step title={"Deliveries due (" + list.length + ")"} emoji="📅" onBack={onExit}>
    <PagedTiles items={list} perPage={6} cols={2} empty="No deliveries are expected" render={(d) => { const t = dueTime(d.expectedDate); const late = t < today;
      return <Tile key={d.id} emoji="🚚" small tone={late ? "amber" : "gray"} label={d.supplier || d.ref} sub={[d.ref, (d.rolls || []).length + " roll" + ((d.rolls || []).length === 1 ? "" : "s"), d.expectedDate ? (late ? "overdue, was " : "due ") + d.expectedDate : "no date"].join(" · ")} onClick={() => setSel(d)} />; }} /></Step>;
}
