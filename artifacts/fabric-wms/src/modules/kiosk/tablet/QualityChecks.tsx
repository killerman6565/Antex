import { useEffect, useState } from "react";
import { omApi, qualityApi, purchasingApi, send } from "@/lib/erpApi";
import { api } from "@/modules/robot/lib/api";
import { parseBundleScan } from "@/lib/bundlePrint";
import { rollIdFromScan } from "@/lib/code128";
import { Tile, TileGrid, PagedTiles, NumPad, ScanPanel, Step, emojiFor } from "@/modules/kiosk/tablet/ui";
import { Pic } from "@/modules/kiosk/tablet/pic";
import { Loading, needName } from "@/modules/kiosk/tablet/common";
import { OrderPicker, type FlowProps } from "@/modules/kiosk/tablet/QualityFlows";
import { blankInspection, autoResult } from "@/modules/om/components/qms/Inspections";
import { STAGE_CHOICES, DISPOSITIONS } from "@/modules/om/components/qms/NcRegister";
import { formDef, iso } from "@/modules/om/components/qms/qmsApi";

// The quality inspector's question-and-answer jobs: order checklists and audit sheets, receiving checks, raising a non-conformance, and what is still open.

// ---------------------------------------------------------------------------------------------------------------- order checklists and audit sheets
/** The tick-sheets set up under Settings, Quality. With an order: the sheets that belong to a control point. Without: the internal audit sheets. */
export function ChecklistFlow({ who, say, onExit, audit }: FlowProps & { audit?: boolean }) {
  const [order, setOrder] = useState<any>(null); const [sheets, setSheets] = useState<any[] | null>(null); const [sheet, setSheet] = useState<any>(null); const [ans, setAns] = useState<string[]>([]); const [i, setI] = useState(0); const [busy, setBusy] = useState(false);
  useEffect(() => { omApi<any[]>("/quality/qms/records/checklists").then((l) => setSheets(l)).catch((e) => { say(e.message, true); setSheets([]); }); }, []);
  if (!audit && !order) return <OrderPicker say={say} onBack={onExit} onPick={setOrder} />;
  if (!sheets) return <Loading />;
  const back = () => { if (audit) onExit(); else setOrder(null); };
  const shown = sheets.filter((s) => (audit ? !String(s.cp || "") : !!String(s.cp || "")));
  if (!sheet) return <Step title={audit ? "Which audit?" : order.orderNo + ": which checklist?"} emoji="📋" onBack={back}>
    <PagedTiles items={shown} perPage={6} cols={2} empty="No checklists are set up" render={(s) => <Tile key={s.id} emoji="📋" label={String(s.name)} sub={s.cp ? String(s.cp) : undefined} small tone="gray" onClick={() => { const n = String(s.items || "").split("\n").map((x) => x.trim()).filter(Boolean); if (!n.length) { say("This checklist has no questions yet.", true); return; } setSheet({ ...s, list: n }); setAns(n.map(() => "")); setI(0); }} />} /></Step>;
  const list: string[] = sheet.list; const fails = ans.filter((a) => a === "fail").length;
  const answer = (v: string) => { setAns(ans.map((a, k) => (k === i ? v : a))); setI(i + 1); };
  const save = async () => {
    if (!who) { say(needName, true); return; }
    if (busy) return; setBusy(true);
    try {
      const d = blankInspection(formDef("checklist")!, { key: sheet.key, name: sheet.name, cp: sheet.cp || "", items: sheet.items }, { inspector: who, checklist: list.map((item, k) => ({ item, result: ans[k] as "ok" | "fail" | "na" })), ...(order ? { orderId: String(order.id), orderNo: String(order.orderNo), client: String(order.client || ""), style: String(order.styleName || "") } : {}) });
      d.result = autoResult(d);
      await omApi("/quality/qms/inspections", send("POST", d));
      say(sheet.name + (order ? " " + order.orderNo : "") + ": " + d.result.toUpperCase() + (fails ? ", " + fails + " failed" : ""), d.result !== "Pass"); onExit();
    } catch (e: any) { say(e.message, true); } finally { setBusy(false); }
  };
  if (i >= list.length) return <Step title={sheet.name} emoji="📋" onBack={() => setI(list.length - 1)}>
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex min-h-0 flex-1 items-center justify-center rounded-3xl border-4 border-gray-300 bg-white p-6 text-center text-4xl font-semibold">{list.length + " answered: " + (fails ? fails + " failed" : "all fine")}</div>
      <div className="h-40 shrink-0"><TileGrid cols={2}><Tile emoji="↩️" label="Check again" tone="gray" onClick={() => setI(0)} /><Tile emoji={fails ? "❌" : "✅"} label={fails ? "Save as failed" : "Save"} tone={fails ? "red" : "green"} onClick={save} /></TileGrid></div>
    </div></Step>;
  return <Step title={(i + 1) + " of " + list.length} emoji="📋" onBack={() => (i > 0 ? setI(i - 1) : setSheet(null))}>
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex min-h-0 flex-1 items-center justify-center rounded-3xl border-4 border-gray-300 bg-white p-6 text-center text-4xl font-semibold leading-snug" data-testid="check-question">{list[i]}</div>
      <div className="h-44 shrink-0"><TileGrid cols={3}><Tile emoji="👍" label="Pass" tone="green" onClick={() => answer("ok")} /><Tile emoji="👎" label="Fail" tone="red" onClick={() => answer("fail")} /><Tile emoji="➡️" label="Not applicable" tone="gray" onClick={() => answer("na")} /></TileGrid></div>
    </div></Step>;
}

// ---------------------------------------------------------------------------------------------------------------- receiving check
// The three checks of the fabric store's receive screen, answered Pass, Fail or Skip. The quality system's receiving endpoint takes a sample and a defect count and decides
// pass or fail itself, so each check that was answered is one unit in the sample and each Fail is one defect.
const RCHECKS = [["Colour", "🎨"], ["Width and weight", "📏"], ["Packaging", "📦"]] as const;
export function ReceivingFlow({ who, say, onExit }: FlowProps) {
  const [kind, setKind] = useState<"" | "fabric" | "trim">(""); const [vendors, setVendors] = useState<any[] | null>(null); const [vendor, setVendor] = useState<any>(null); const [res, setRes] = useState<string[]>(["", "", ""]); const [busy, setBusy] = useState(false);
  useEffect(() => { purchasingApi<any[]>("/vendors").then((l) => setVendors((Array.isArray(l) ? l : []).filter((v) => v.active !== false))).catch((e) => { say(e.message, true); setVendors([]); }); }, []);
  if (!kind) return <Step title="What came in?" emoji="📥" onBack={onExit}><TileGrid cols={2}><Tile emoji="🧵" label="Fabric" tone="blue" onClick={() => setKind("fabric")} /><Tile emoji="🔘" label="Trims" tone="blue" onClick={() => setKind("trim")} /></TileGrid></Step>;
  if (!vendors) return <Loading />;
  if (!vendor) return <Step title="Which supplier?" emoji="🚚" onBack={() => setKind("")}><PagedTiles items={vendors} perPage={9} cols={3} empty="No suppliers are set up" render={(v) => <Tile key={v.id} emoji="🚚" label={String(v.name)} small tone="gray" onClick={() => setVendor(v)} />} /></Step>;
  const asked = res.filter((r) => r === "PASS" || r === "FAIL").length; const bad = RCHECKS.filter((_, k) => res[k] === "FAIL").map(([n]) => n);
  const save = async () => {
    if (!who) { say(needName, true); return; }
    if (!asked) { say("Answer at least one check.", true); return; }
    if (busy) return; setBusy(true);
    try {
      const r = await qualityApi<any>("/receiving", send("POST", { kind, vendorId: vendor.id, supplier: vendor.name, sampleSize: asked, defects: bad.length, defectNote: bad.length ? "Failed on the quality tablet: " + bad.join(", ") : "", receivedBy: who, by: who }));
      say(vendor.name + ": " + (r.result === "fail" ? "FAILED. A non-conformance was raised." : "passed"), r.result === "fail"); onExit();
    } catch (e: any) { say(e.message, true); } finally { setBusy(false); }
  };
  const saveBtn = <button type="button" className="h-full rounded-2xl border-4 border-green-700 bg-green-600 px-6 text-xl font-semibold text-white disabled:opacity-40" disabled={!asked} onClick={save} data-testid="receiving-save"><span className="inline-flex items-center gap-2"><Pic e="✅" className="h-6 w-6" />Save</span></button>;
  return <Step title={vendor.name} emoji="📥" onBack={() => setVendor(null)} right={saveBtn}>
    <div className="grid h-full min-h-0 grid-rows-3 gap-3">
      {RCHECKS.map(([name, e], k) => <div key={name} className="grid min-h-0 grid-cols-[1fr_3fr] gap-3">
        <div className="flex items-center justify-center gap-3 rounded-2xl border-4 border-gray-300 bg-white text-2xl font-semibold"><Pic e={e} className="h-9 w-9" />{name}</div>
        <div className="grid min-h-0 grid-cols-3 gap-3">
          {([["PASS", "Pass", "green"], ["FAIL", "Fail", "red"], ["", "Skip", "gray"]] as const).map(([v, t, tone]) => <button key={t} type="button" data-testid={"rc-" + k + "-" + t}
            className={"rounded-2xl border-4 text-2xl font-semibold " + (res[k] === v ? (tone === "green" ? "border-green-700 bg-green-600 text-white" : tone === "red" ? "border-red-700 bg-red-600 text-white" : "border-gray-600 bg-gray-500 text-white") : "border-gray-300 bg-white text-gray-800")}
            onClick={() => setRes(res.map((x, j) => (j === k ? v : x)))}>{t}</button>)}
        </div>
      </div>)}
    </div></Step>;
}

// ---------------------------------------------------------------------------------------------------------------- raise a non-conformance
type What = { text: string; orderId?: string; orderNo?: string; client?: string; ref?: string };
export function NcFlow({ who, say, onExit }: FlowProps) {
  const [mode, setMode] = useState<"" | "order" | "bundle" | "roll">(""); const [what, setWhat] = useState<What | null>(null); const [stage, setStage] = useState(""); const [reason, setReason] = useState("");
  const [disp, setDisp] = useState<string | null>(null); const [num, setNum] = useState(""); const [reasons, setReasons] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  useEffect(() => { omApi<any[]>("/quality/qms/records/reasons").then((r) => setReasons(r.map((x) => String(x.reason)).filter(Boolean))).catch(() => undefined); }, []);
  const reset = () => { setMode(""); setWhat(null); setStage(""); setReason(""); setDisp(null); setNum(""); };
  const save = async (qty: number | null) => {
    if (!who) { say(needName, true); return; }
    if (busy) return; setBusy(true);
    try {
      const w = what as What;
      const problem = reason + (w.text ? " (" + w.text + ")" : "") + ". Raised on the quality tablet by " + who + ".";
      const r = await omApi<any>("/quality/actions", send("POST", { problem, stage, reasonCode: reason, qtyAffected: qty, disposition: disp || "", orderId: w.orderId || "", orderNo: w.orderNo || "", client: w.client || "", source: "Raised by hand", sourceRef: w.ref || "", sourceDate: iso(new Date()) }));
      say("Non-conformance #" + r.id + " raised"); onExit();
    } catch (e: any) { say(e.message, true); } finally { setBusy(false); }
  };
  if (!mode) return <Step title="What is it about?" emoji="⚠️" onBack={onExit}><TileGrid cols={2}>
    <Tile emoji="🧾" label="An order" tone="blue" onClick={() => setMode("order")} /><Tile emoji="🏷️" label="A bundle" sub="Scan the ticket" tone="blue" onClick={() => setMode("bundle")} />
    <Tile emoji="🧵" label="A roll" sub="Scan the label" tone="blue" onClick={() => setMode("roll")} /><Tile emoji="➡️" label="Nothing in particular" tone="gray" onClick={() => { setMode("order"); setWhat({ text: "" }); }} /></TileGrid></Step>;
  if (!what) {
    if (mode === "order") return <OrderPicker say={say} onBack={reset} onPick={(o) => setWhat({ text: "order " + o.orderNo, orderId: String(o.id), orderNo: String(o.orderNo), client: String(o.client || ""), ref: "Order " + o.orderNo })} />;
    if (mode === "bundle") return <Step title="Scan the bundle ticket" emoji="🏷️" onBack={reset}><ScanPanel emoji="🏷️" prompt="Scan the bundle ticket" onScan={async (raw) => {
      const p = parseBundleScan(raw); if (!p || !p.runId) { say("Scan the whole ticket.", true); return; }
      try { const run = await api<any>("/bundles/" + p.runId); setWhat({ text: "bundle " + String(p.no).padStart(3, "0") + " of " + run.code, orderNo: String(run.orderNo || ""), client: String(run.customer || ""), ref: "Bundle " + run.code + "-" + String(p.no).padStart(3, "0") }); } catch (e: any) { say(e.message, true); }
    }} /></Step>;
    return <Step title="Scan the roll label" emoji="🧵" onBack={reset}><ScanPanel emoji="🧵" prompt="Scan the roll label" onScan={async (raw) => {
      const id = rollIdFromScan(raw) || raw.trim();
      try { const r = await fetch("/api/rolls/" + encodeURIComponent(id)); if (!r.ok) throw new Error("No roll " + id); const roll = await r.json(); setWhat({ text: "roll " + roll.rollId + ", " + roll.type + " " + roll.colour, ref: "Roll " + roll.rollId }); } catch (e: any) { say(e.message, true); }
    }} /></Step>;
  }
  if (!stage) return <Step title="Where did it happen?" emoji="⚠️" onBack={() => setWhat(null)}><PagedTiles items={STAGE_CHOICES} perPage={6} cols={3} render={(s) => <Tile key={s} emoji="📍" label={s} small tone="gray" onClick={() => setStage(s)} />} /></Step>;
  if (!reason) return <Step title="What was wrong?" emoji="⚠️" onBack={() => setStage("")}><PagedTiles items={reasons} perPage={9} cols={3} empty="No reasons are set up" render={(r) => <Tile key={r} emoji={emojiFor(r)} label={r} small tone="amber" onClick={() => setReason(r)} />} /></Step>;
  if (disp === null) return <Step title="What happens to the goods?" emoji="⚠️" onBack={() => setReason("")}><TileGrid cols={3}>
    {DISPOSITIONS.map((d) => <Tile key={d} emoji="📦" label={d} tone="gray" onClick={() => setDisp(d)} />)}<Tile emoji="🤔" label="Decide later" tone="gray" onClick={() => setDisp("")} /></TileGrid></Step>;
  return <Step title="How many garments?" emoji="⚠️" onBack={() => setDisp(null)}>
    <div className="grid h-full min-h-0 grid-cols-[2fr_1fr] gap-3"><NumPad value={num} onChange={setNum} max={5} label="Garments affected" okLabel="Raise it" onOk={() => save(Number(num))} /><TileGrid cols={1}><Tile emoji="➡️" label="Skip" sub="Not counted" tone="gray" onClick={() => save(null)} /></TileGrid></div></Step>;
}

// ---------------------------------------------------------------------------------------------------------------- what is open
const daysSince = (iso8: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso8)) / 86400000));
export function OpenFlow({ say, onExit }: Pick<FlowProps, "say" | "onExit">) {
  const [list, setList] = useState<any[] | null>(null);
  useEffect(() => { omApi<any[]>("/quality/actions").then((l) => setList(l.filter((a) => a.status === "open").sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)))).catch((e) => { say(e.message, true); setList([]); }); }, []);
  if (!list) return <Loading />;
  const today = iso(new Date());
  return <Step title={list.length + " open"} emoji="📋" onBack={onExit}>
    <PagedTiles items={list} perPage={6} cols={2} empty="Nothing is open" render={(a) => { const late = !!a.due && a.due < today; const d = daysSince(a.createdAt);
      return <Tile key={a.id} emoji={late ? "⚠️" : "📋"} label={"#" + a.id + " " + String(a.reasonCode || a.problem).slice(0, 44)} sub={[a.orderNo, a.stage, d + " day" + (d === 1 ? "" : "s") + " open", late ? "past due" : ""].filter(Boolean).join(" · ")} small tone={late ? "red" : "gray"} badge={d} />; }} /></Step>;
}
