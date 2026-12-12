import { useEffect, useState } from "react";
import { SignaturePad } from "@/components/signature-pad";
import { RollLabelsDialog } from "@/components/roll-labels-dialog";
import { saveLotCard } from "@/components/lot-cards";
import { uploadPhoto } from "@/lib/uploadPhoto";
import { rollIdFromScan } from "@/lib/code128";
import { useLang } from "@/lib/i18n";
import { Tile, TileGrid, PagedTiles, NumPad, ScanPanel, Step } from "@/modules/kiosk/tablet/ui";
import { Pic, Lead } from "@/modules/kiosk/tablet/pic";

// The fabric store's other jobs: receive a delivery (with the four checks, a photo of each dye lot and two signatures, then the roll labels), move a roll, count a roll,
// and the manager's say-so when fabric is issued. Same rules as the other tablets: one decision per screen, big buttons.
type Say = (text: string, error?: boolean) => void;
const needName = "Touch the name button at the top and put your name in first.";
export const j = (method: string, body: unknown) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export async function call<T = any>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init); const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((b && b.error) || "Something went wrong");
  return b as T;
}
const Loading = () => { const { t } = useLang(); return <div className="flex h-full items-center justify-center text-3xl text-gray-500">{t("Loading…")}</div>; };
const bigGreen = "h-16 w-full shrink-0 rounded-2xl border-4 border-green-700 bg-green-600 text-3xl font-semibold text-white disabled:opacity-40";

/** The deliveries still to be received. The same test as the Expected deliveries page (status EXPECTED); the empty placeholder a failed "unexpected delivery" can leave behind (no roll lines) is left out. */
export const expectedOnly = (l: unknown): any[] => (Array.isArray(l) ? l.filter((d) => d && d.status === "EXPECTED" && Array.isArray(d.rolls) && d.rolls.length > 0) : []);

// ---------------------------------------------------------------------------------------------------------------- bin picker
export function BinPicker({ onPick, current }: { onPick: (bin: string) => void; current?: string }) {
  const { t } = useLang();
  const [bins, setBins] = useState<any[] | null>(null); const [scan, setScan] = useState(false); const [msg, setMsg] = useState("");
  useEffect(() => { call<any>("/api/bins").then((b) => setBins(b.bins || [])).catch(() => setBins([])); }, []);
  if (!bins) return <Loading />;
  const names = bins.map((b) => String(b.name));
  if (scan) return <ScanPanel emoji="📍" prompt="Scan the bin label" status={msg} onScan={(c) => {
    const x = c.trim(); const hit = names.find((n) => n.toLowerCase() === x.toLowerCase()) || (["RECEIVING", "QUARANTINE"].find((n) => n === x.toUpperCase()));
    if (hit) onPick(hit); else setMsg("No bin called " + x);
  }} extra={<button type="button" className="h-14 rounded-2xl border-4 border-gray-300 bg-white px-5 text-2xl font-semibold" onClick={() => setScan(false)}><Lead>{"⬅️ " + t("Pick from the list")}</Lead></button>} />;
  return <div className="flex h-full min-h-0 flex-col gap-2">
    <button type="button" className="h-14 shrink-0 rounded-2xl border-4 border-blue-600 bg-blue-100 text-2xl font-semibold" onClick={() => setScan(true)} data-testid="bin-scan"><Lead>{"📷 " + t("Scan the bin label")}</Lead></button>
    <div className="min-h-0 flex-1"><PagedTiles items={bins} perPage={12} cols={4} empty="No bins set up" render={(b) =>
      <Tile key={b.name} small label={b.name} sub={b.rolls ? b.rolls + " roll" + (b.rolls === 1 ? "" : "s") : "empty"} tone={b.name === current ? "green" : b.rolls ? "blue" : "gray"} onClick={() => onPick(b.name)} />} /></div>
  </div>;
}

// ---------------------------------------------------------------------------------------------------------------- checks, dye lot photos, labels (shared with the unexpected delivery)
export const CHECKS = [["qcColour", "Colour", "🎨"], ["qcShade", "Shade within each lot", "🎨"], ["qcWidth", "Width and weight", "📏"], ["qcPackaging", "Packaging", "📦"]] as const;
export const emptyQc = (): Record<string, string> => ({ qcColour: "", qcShade: "", qcWidth: "", qcPackaging: "" });

/** PASS, FAIL or Not checked for each check. A FAIL sends every roll of the delivery to quarantine (the server does that). */
export function ChecksStep({ qc, setQc, onBack, onNext }: { qc: Record<string, string>; setQc: (q: Record<string, string>) => void; onBack: () => void; onNext: () => void }) {
  const { t } = useLang();
  const failed = Object.values(qc).includes("FAIL"); const allChecked = Object.values(qc).every((v) => v);
  return <Step title="Check the delivery" emoji="🔍" onBack={onBack}>
    <div className="flex h-full min-h-0 flex-col gap-2">
      {CHECKS.map(([k, label, em]) => <div key={k} className="grid min-h-0 flex-1 grid-cols-[1.2fr_1fr_1fr_1fr] items-stretch gap-2">
        <div className="flex items-center rounded-2xl border-4 border-gray-300 bg-white px-3 text-2xl font-semibold"><Pic e={em} className="mr-2 h-7 w-7" />{t(label)}</div>
        {[["PASS", "Pass", "green"], ["FAIL", "Fail", "red"], ["Not checked", "Skip", "gray"]].map(([v, x, tone]) => <button key={v} type="button" data-testid={k + "-" + v} onClick={() => setQc({ ...qc, [k]: v })}
          className={"rounded-2xl border-4 text-2xl font-semibold " + (qc[k] === v ? (tone === "green" ? "border-green-700 bg-green-600 text-white" : tone === "red" ? "border-red-700 bg-red-600 text-white" : "border-gray-600 bg-gray-500 text-white") : "border-gray-300 bg-white text-gray-800")}>{t(x)}</button>)}
      </div>)}
      <div className="shrink-0">{failed && <div className="mb-1 rounded-xl bg-red-100 px-3 py-1 text-center text-lg font-semibold text-red-800">{t("A fail sends every roll in this delivery to quarantine.")}</div>}
        <button type="button" disabled={!allChecked} onClick={onNext} data-testid="to-lots" className={bigGreen}><Lead className="h-8 w-8">{"➡️ " + t("Next")}</Lead></button></div>
    </div></Step>;
}

export type LotPair = { type: string; lot: string };
/** The different dye lots in a list of rolls (a roll with no lot number has no dye lot to photograph). */
export const lotPairs = (rows: { type: string; lot: string }[]): LotPair[] => {
  const seen = new Set<string>(); const out: LotPair[] = [];
  for (const r of rows) { const type = String(r.type || "").trim(); const lot = String(r.lot || "").trim(); const k = type + "||" + lot; if (type && lot && !seen.has(k)) { seen.add(k); out.push({ type, lot }); } }
  return out;
};
export const lotKeyOf = (p: LotPair) => p.type + "||" + p.lot;

/** One swatch photo per dye lot, taken with the tablet camera. Optional: the photos build the record of supplier shade changes. They are saved as dye lot cards once the delivery is received. */
export function LotPhotosStep({ pairs, photos, setPhoto, say, onBack, onNext }: { pairs: LotPair[]; photos: Record<string, string>; setPhoto: (key: string, path: string) => void; say: Say; onBack: () => void; onNext: () => void }) {
  const { t } = useLang(); const [busy, setBusy] = useState("");
  const take = async (p: LotPair, file?: File) => {
    if (!file) return; const k = lotKeyOf(p); setBusy(k);
    try { setPhoto(k, await uploadPhoto(file)); } catch (e: any) { say(e.message, true); }
    setBusy("");
  };
  return <Step title="Photo of each dye lot" emoji="📷" onBack={onBack}>
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="shrink-0 text-xl text-gray-600">{t("Fold a piece of the lot onto a card and photograph it. You can skip this.")}</div>
      <div className="min-h-0 flex-1"><PagedTiles items={pairs} perPage={4} cols={2} render={(p) => { const k = lotKeyOf(p); const has = !!photos[k];
        return <label key={k} data-testid={"lot-photo-" + p.lot} className={"flex h-full min-h-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-4 px-2 text-center " + (has ? "border-green-600 bg-green-50" : "border-blue-500 bg-blue-50")}>
          <Pic e={has ? "✅" : "📷"} className="h-10 w-10" />
          <span className="text-xl font-semibold leading-tight">{p.type}</span>
          <span className="text-lg text-gray-700">{t("Lot " + p.lot)}</span>
          <span className="text-base font-medium">{busy === k ? t("Sending the photo…") : has ? t("Photo added. Touch to retake.") : t("Touch to take the photo")}</span>
          <input type="file" accept="image/*" capture="environment" className="hidden" disabled={busy !== ""} onChange={(e) => { take(p, e.target.files ? e.target.files[0] : undefined); e.target.value = ""; }} />
        </label>; }} /></div>
      <button type="button" disabled={busy !== ""} onClick={onNext} data-testid="to-sign" className={bigGreen}><Lead className="h-8 w-8">{"✍️ " + t("Next: signatures")}</Lead></button>
    </div></Step>;
}

/** Saves the lot photos as dye lot cards after a delivery is received. Returns how many could not be saved (the receiving itself is already done). */
export async function saveLotPhotos(supplier: string, ref: string, by: string, pairs: LotPair[], photos: Record<string, string>): Promise<number> {
  let failed = 0;
  for (const p of pairs) { const path = photos[lotKeyOf(p)]; if (!path) continue; try { await saveLotCard({ supplier, type: p.type, lot: p.lot, photoPath: path, deliveryRef: ref, by }); } catch { failed++; } }
  return failed;
}

/** Straight after a receive: the labels for the rolls just made, ready to print. Closing the print window leaves the receive. */
export function LabelsAfterReceive({ rollIds, title, onExit }: { rollIds: string[]; title: string; onExit: () => void }) {
  const [open, setOpen] = useState(true);
  return <>
    <Step title="Print the roll labels" emoji="🖨" onBack={onExit}>
      <TileGrid cols={2}>
        <Tile emoji="🖨" label="Print the labels" sub={rollIds.length + " roll" + (rollIds.length === 1 ? "" : "s")} tone="green" onClick={() => setOpen(true)} />
        <Tile emoji="✅" label="Done" tone="gray" onClick={onExit} />
      </TileGrid></Step>
    {open && <RollLabelsDialog rollIds={rollIds} title={title} onClose={() => setOpen(false)} />}
  </>;
}

// ---------------------------------------------------------------------------------------------------------------- receive a delivery
type RollIn = { idx: number; label: string; type: string; lot: string; planned: number; arrived: boolean; metres: string; loc: string };

const rollsOf = (d: any): RollIn[] => d.rolls.map((r: any) => ({ idx: r.idx, label: r.type + (r.lot ? " · lot " + r.lot : ""), type: String(r.type || ""), lot: String(r.lot || ""), planned: Number(r.metres) || 0, arrived: true, metres: "", loc: "" }));

/** Pass `initial` (a delivery from the list of expected ones) to go straight to counting it. */
export function ReceiveFlow({ who, say, onExit, initial, onUnexpected }: { who: string; say: Say; onExit: () => void; initial?: any; onUnexpected?: () => void }) {
  const { t } = useLang();
  const [list, setList] = useState<any[] | null>(null); const [err, setErr] = useState(""); const [dl, setDl] = useState<any>(initial || null); const [rolls, setRolls] = useState<RollIn[]>(initial ? rollsOf(initial) : []);
  const [stage, setStage] = useState<"rolls" | "roll" | "bin" | "checks" | "lots" | "sign">("rolls"); const [cur, setCur] = useState(0); const [num, setNum] = useState("");
  const [qc, setQc] = useState<Record<string, string>>(emptyQc()); const [photos, setPhotos] = useState<Record<string, string>>({}); const [guard, setGuard] = useState<string | null>(null); const [mgr, setMgr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [labels, setLabels] = useState<string[] | null>(null);
  const load = () => { setErr(""); setList(null); call<any>("/api/deliveries").then((l) => setList(expectedOnly(l))).catch((e) => { setErr(e.message); setList([]); }); };
  useEffect(() => { if (!initial) load(); }, []);
  const set = (i: number, p: Partial<RollIn>) => setRolls((rs) => rs.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const ready = rolls.length > 0 && rolls.every((r) => !r.arrived || (Number(r.metres) > 0 && r.loc)) && rolls.some((r) => r.arrived);
  const failed = Object.values(qc).includes("FAIL");
  const lastBin = (rolls.find((r) => r.loc) || { loc: "" }).loc;
  const pairs = lotPairs(rolls.filter((r) => r.arrived));

  if (labels && dl) return <LabelsAfterReceive rollIds={labels} title={dl.ref + " labels"} onExit={onExit} />;
  if (!list && !initial) return <Loading />;
  if (!dl) return <Step title="Which delivery?" emoji="📥" onBack={onExit}>
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="min-h-0 flex-1">{(list || []).length === 0
        ? <div className="flex h-full flex-col items-center justify-center gap-4 rounded-3xl border-4 border-dashed border-gray-300 px-8 text-center" data-testid="no-expected">
          <Pic e={err ? "⚠️" : "📅"} className="h-16 w-16 text-gray-500" />
          <div className="text-3xl font-semibold text-gray-700">{err ? t("The list of deliveries could not be loaded.") : t("No deliveries are expected")}</div>
          <div className="text-xl text-gray-600">{err ? t(err) : t("Nothing is waiting on the Expected deliveries list. If a delivery has arrived anyway, receive it as an unexpected delivery.")}</div>
          <button type="button" onClick={load} className="h-14 rounded-2xl border-4 border-gray-300 bg-white px-6 text-2xl font-semibold active:bg-gray-100" data-testid="reload-deliveries"><Lead>{"↩ " + t("Try again")}</Lead></button>
        </div>
        : <PagedTiles items={list || []} perPage={6} cols={2} render={(d) => <Tile key={d.id} emoji="🚚" label={d.supplier || d.ref} sub={d.ref + " · " + d.rolls.length + " roll" + (d.rolls.length === 1 ? "" : "s") + (d.expectedDate ? " · due " + d.expectedDate : "")} tone="gray" small
          onClick={() => { setDl(d); setStage("rolls"); setRolls(rollsOf(d)); }} />} />}</div>
      {onUnexpected && <button type="button" onClick={onUnexpected} data-testid="unexpected-delivery" className="h-16 w-full shrink-0 rounded-2xl border-4 border-amber-500 bg-amber-100 text-2xl font-semibold text-amber-950 active:bg-amber-200"><Lead className="h-8 w-8">{"🎁 " + t("Not on this list? Receive an unexpected delivery")}</Lead></button>}
    </div>
  </Step>;

  const back = () => { if (stage === "rolls") { if (initial) onExit(); else setDl(null); } else if (stage === "roll" || stage === "bin" || stage === "checks") setStage("rolls"); else if (stage === "lots") setStage("checks"); else setStage(pairs.length ? "lots" : "checks"); };
  if (stage === "roll") { const r = rolls[cur]; return <Step title={"Roll " + r.idx + " · " + r.label} emoji="🧵" onBack={back}>
    <div className="grid h-full min-h-0 grid-cols-[2fr_1fr] gap-3">
      <NumPad decimal max={7} value={num} onChange={setNum} label="Metres on the roll" hint={"Expected " + r.planned + " m"} onOk={() => { const loc = r.loc || lastBin; set(cur, { arrived: true, metres: num, loc }); setStage(loc ? "rolls" : "bin"); }} okLabel="Confirm" />
      <TileGrid cols={1}>
        <Tile emoji="📍" label={r.loc ? "Bin " + r.loc : "Choose the bin"} tone="blue" small onClick={() => { if (Number(num) > 0) set(cur, { arrived: true, metres: num }); setStage("bin"); }} />
        <Tile emoji="❌" label="Did not arrive" tone="red" small onClick={() => { set(cur, { arrived: false, metres: "", loc: "" }); setStage("rolls"); }} />
      </TileGrid>
    </div></Step>; }
  if (stage === "bin") return <Step title="Where does it go?" emoji="📍" onBack={() => setStage(rolls[cur].metres ? "rolls" : "roll")}>
    <BinPicker current={rolls[cur].loc} onPick={(b) => { set(cur, { loc: b }); setStage("rolls"); }} /></Step>;

  if (stage === "checks") return <ChecksStep qc={qc} setQc={setQc} onBack={back} onNext={() => setStage(pairs.length ? "lots" : "sign")} />;
  if (stage === "lots") return <LotPhotosStep pairs={pairs} photos={photos} setPhoto={(k, p) => setPhotos((x) => ({ ...x, [k]: p }))} say={say} onBack={back} onNext={() => setStage("sign")} />;

  if (stage === "sign") return <Step title="Guard and manager sign" emoji="✍️" onBack={back}>
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-3"><SignaturePad label={t("Guard")} value={guard} onChange={setGuard} /><SignaturePad label={t("Manager")} value={mgr} onChange={setMgr} /></div>
      <button type="button" disabled={!guard || !mgr || busy} data-testid="receive-confirm" className={bigGreen} onClick={async () => {
        if (!who) { say(needName, true); return; }
        setBusy(true);
        try {
          const out = await call<any>("/api/deliveries/" + dl.id + "/receive", j("POST", {
            receivedBy: who, guardSignature: guard, managerSignature: mgr, qcColour: qc.qcColour, qcShade: qc.qcShade, qcWidth: qc.qcWidth, qcPackaging: qc.qcPackaging, qcNotes: failed ? "Failed on the store tablet (" + who + ")" : "",
            items: rolls.map((r) => ({ idx: r.idx, arrived: r.arrived, actualMetres: r.arrived ? Number(r.metres) : 0, storageLoc: r.arrived ? r.loc : "" })),
          }));
          const noPhoto = await saveLotPhotos(String(dl.supplier || ""), String(dl.ref || ""), who, pairs, photos);
          const ids: string[] = Array.isArray(out && out.rollIds) ? out.rollIds : [];
          say((failed ? dl.ref + " received. The rolls are in quarantine." : dl.ref + " received") + (noPhoto ? ". " + noPhoto + " dye lot photo" + (noPhoto === 1 ? "" : "s") + " could not be saved." : ""), noPhoto > 0);
          if (ids.length) setLabels(ids); else onExit();
        } catch (e: any) { say(e.message, true); } finally { setBusy(false); }
      }}><Lead className="h-8 w-8">{"✅ " + t("Receive the delivery")}</Lead></button>
    </div></Step>;

  // the roll list
  return <Step title={dl.ref + " · " + (dl.supplier || "delivery")} emoji="📥" onBack={back}>
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="min-h-0 flex-1"><PagedTiles items={rolls} perPage={4} cols={1} render={(r, i) => <div key={r.idx} className="grid h-full grid-cols-[1fr_auto] gap-2">
        <button type="button" data-testid={"roll-row-" + r.idx} onClick={() => { setCur(i); setNum(r.metres || (r.planned ? String(r.planned) : "")); setStage("roll"); }} className={"flex h-full items-center justify-between rounded-2xl border-4 px-4 text-left text-xl font-semibold " + (!r.arrived ? "border-red-300 bg-red-50 text-red-800" : r.metres && r.loc ? "border-green-600 bg-green-50" : "border-gray-300 bg-white")}>
          <span>{t("Roll " + r.idx + " · " + r.label)}<span className="block text-base font-normal text-gray-600">{t("expected " + r.planned + " m")}</span></span>
          <span className="text-right">{!r.arrived ? t("Did not arrive") : r.metres ? r.metres + " m · " + (r.loc || t("no bin")) : t("Touch to count")}</span></button>
        <button type="button" aria-label={t("Did not arrive")} onClick={() => set(i, r.arrived ? { arrived: false, metres: "", loc: "" } : { arrived: true })} className="w-20 rounded-2xl border-4 border-gray-300 bg-white text-3xl"><Pic e={r.arrived ? "❌" : "↩️"} className="mx-auto h-8 w-8" /></button>
      </div>} /></div>
      <button type="button" disabled={!ready} onClick={() => setStage("checks")} data-testid="to-checks" className={bigGreen}><Lead className="h-8 w-8">{"🔍 " + t("Next: checks")}</Lead></button>
    </div></Step>;
}

// ---------------------------------------------------------------------------------------------------------------- move a roll
/** Pass `initial` (a roll already found) to go straight to choosing the bin; the flow then closes after the move. */
export function MoveFlow({ who, say, onExit, initial }: { who: string; say: Say; onExit: () => void; initial?: any }) {
  const [roll, setRoll] = useState<any>(initial || null); const [msg, setMsg] = useState("");
  if (!roll) return <Step title="Scan the roll to move" emoji="🔀" onBack={onExit}><ScanPanel emoji="🧵" prompt="Scan the roll" status={msg} onScan={async (c) => {
    try { setRoll(await call("/api/rolls/" + encodeURIComponent(rollIdFromScan(c) || c))); setMsg(""); } catch { setMsg("No roll for that code"); } }} /></Step>;
  return <Step title={roll.rollId + " is in " + (roll.storageLoc || "no bin") + ". Where to?"} emoji="🔀" onBack={() => (initial ? onExit() : setRoll(null))}>
    <BinPicker current={roll.storageLoc} onPick={async (b) => {
      if (!who) { say(needName, true); return; }
      try { await call("/api/rolls/" + encodeURIComponent(roll.id) + "/relocate", j("PATCH", { storageLoc: b, operator: who })); say(roll.rollId + " moved to " + b); if (initial) onExit(); else setRoll(null); }
      catch (e: any) { say(e.message, true); } }} /></Step>;
}

// ---------------------------------------------------------------------------------------------------------------- stock take
/** Pass `initial` (a roll already found) to go straight to counting it; the flow then closes after the count. */
export function StockTakeFlow({ who, say, onExit, initial }: { who: string; say: Say; onExit: () => void; initial?: any }) {
  const [roll, setRoll] = useState<any>(initial || null); const [num, setNum] = useState(""); const [msg, setMsg] = useState("");
  if (!roll) return <Step title="Scan the roll to count" emoji="🧮" onBack={onExit}><ScanPanel emoji="🧵" prompt="Scan the roll" status={msg} onScan={async (c) => {
    try { setRoll(await call("/api/rolls/" + encodeURIComponent(rollIdFromScan(c) || c))); setNum(""); setMsg(""); } catch { setMsg("No roll for that code"); } }} /></Step>;
  return <Step title={roll.rollId + " · " + roll.type} emoji="🧮" onBack={() => (initial ? onExit() : setRoll(null))}>
    <NumPad decimal max={7} value={num} onChange={setNum} label="Metres left on the roll" hint={"The system says " + roll.remain + " m"} okLabel="Save count" onOk={async () => {
      if (!who) { say(needName, true); return; }
      try { await call("/api/rolls/" + encodeURIComponent(roll.id) + "/stocktake", j("PATCH", { actual: Number(num), operator: who, notes: "Counted on the store tablet" }));
        const v = Math.round((Number(num) - Number(roll.remain)) * 10) / 10; say(roll.rollId + " counted: " + num + " m" + (v ? " (" + (v > 0 ? "+" : "") + v + " m against the system)" : " (matches)")); if (initial) onExit(); else setRoll(null); }
      catch (e: any) { say(e.message, true); } }} /></Step>;
}

// ---------------------------------------------------------------------------------------------------------------- manager's say-so on issue
export type IssueApproval = { shadingApprovalBy?: string; excess?: { decision: string; approvedBy: string; extraUnits?: number; customerApproval?: string } };
const DECISIONS: [string, string, string][] = [["REMNANT", "Keep as a remnant", "📦"], ["CUT_EXTRA", "Cut extra units", "✂️"], ["REWORK", "Use for rework", "🔧"]];
const field = "h-14 w-full rounded-2xl border-4 border-gray-300 bg-white px-4 text-2xl";

export function ApprovalStep({ mixed, excess, onBack, onConfirm }: { mixed: boolean; excess: number; onBack: () => void; onConfirm: (a: IssueApproval) => void }) {
  const { t } = useLang();
  const [by, setBy] = useState(""); const [dec, setDec] = useState(""); const [units, setUnits] = useState(""); const [cust, setCust] = useState("");
  const needEx = excess > 0.5; const ok = by.trim() && (!needEx || (dec && (dec !== "CUT_EXTRA" || (Number(units) > 0 && cust.trim()))));
  return <Step title="A manager must approve" emoji="🧑‍💼" onBack={onBack}>
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto">
      <div className="shrink-0 rounded-2xl bg-amber-100 px-4 py-2 text-xl font-semibold text-amber-900">
        {mixed && t("These rolls mix lots or shades. ")}{needEx && t("There is " + Math.round(excess * 10) / 10 + " m more fabric than the cut needs.")}</div>
      <input className={field} placeholder={t("Manager's name")} value={by} onChange={(e) => setBy(e.target.value)} data-testid="approver" />
      {needEx && <>
        <div className="grid shrink-0 grid-cols-3 gap-2">{DECISIONS.map(([v, x, em]) => <button key={v} type="button" onClick={() => setDec(v)} data-testid={"dec-" + v} className={"h-20 rounded-2xl border-4 text-xl font-semibold " + (dec === v ? "border-green-700 bg-green-600 text-white" : "border-gray-300 bg-white")}><span className="inline-flex items-center gap-2"><Pic e={em} className="h-6 w-6" />{t(x)}</span></button>)}</div>
        {dec === "CUT_EXTRA" && <><input className={field} inputMode="numeric" placeholder={t("How many extra units?")} value={units} onChange={(e) => setUnits(e.target.value.replace(/[^0-9.]/g, ""))} />
          <input className={field} placeholder={t("Who at the customer approved, and their reference")} value={cust} onChange={(e) => setCust(e.target.value)} /></>}
      </>}
      <button type="button" disabled={!ok} data-testid="approve-confirm" className={"mt-auto " + bigGreen}
        onClick={() => onConfirm({ ...(mixed ? { shadingApprovalBy: by.trim() } : {}), ...(needEx ? { excess: { decision: dec, approvedBy: by.trim(), extraUnits: Number(units) || 0, customerApproval: cust.trim() } } : {}) })}><Lead className="h-8 w-8">{"✅ " + t("Approve and issue")}</Lead></button>
    </div></Step>;
}
