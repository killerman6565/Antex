import { useEffect, useState } from "react";
import { omApi, qualityApi, send } from "@/lib/erpApi";
import { Tile, TileGrid, PagedTiles, NumPad, ScanPanel, Step, emojiFor } from "@/modules/kiosk/tablet/ui";
import { Pic } from "@/modules/kiosk/tablet/pic";
import { Loading, needName } from "@/modules/kiosk/tablet/common";
import { blankInspection, autoResult, withTotals } from "@/modules/om/components/qms/Inspections";
import { formDef, iso, type Defect } from "@/modules/om/components/qms/qmsApi";

// The quality inspector's counting jobs: an in-line audit, a final AQL audit, measurements against the spec, and fit or pre-production approvals.
// Every list, number and result comes from the quality endpoints the desk pages use. The tablet keeps no rule of its own.
export type Say = (text: string, error?: boolean) => void;
export type FlowProps = { who: string; say: Say; onExit: () => void };
type Sev = "Minor" | "Major" | "Critical";

// ---------------------------------------------------------------------------------------------------------------- pick an order
/** Open orders as big tiles, or scan the order number. The scanner types the number; the match ignores capitals and spaces. */
export function OrderPicker({ onPick, onBack, say, title = "Which order?" }: { onPick: (o: any) => void; onBack: () => void; say: Say; title?: string }) {
  const [orders, setOrders] = useState<any[] | null>(null); const [scan, setScan] = useState(false);
  useEffect(() => { omApi<any[]>("/orders?scope=open").then(setOrders).catch((e) => { say(e.message, true); setOrders([]); }); }, []);
  if (!orders) return <Loading />;
  const find = (raw: string) => {
    const t = raw.trim().toLowerCase().replace(/\s+/g, "");
    const hit = orders.find((o) => String(o.orderNo).toLowerCase().replace(/\s+/g, "") === t) || orders.find((o) => String(o.orderNo).toLowerCase().replace(/\s+/g, "").includes(t));
    if (hit) onPick(hit); else say("No open order " + raw.trim(), true);
  };
  if (scan) return <Step title="Scan the order" emoji="🧾" onBack={() => setScan(false)}><ScanPanel emoji="🧾" prompt="Scan the order number" onScan={find} /></Step>;
  const scanBtn = <button type="button" className="h-full rounded-2xl border-4 border-blue-600 bg-blue-100 px-6 text-xl font-semibold" onClick={() => setScan(true)} data-testid="order-scan"><span className="inline-flex items-center gap-2"><Pic e="📷" className="h-6 w-6" />Scan</span></button>;
  return <Step title={title} emoji="🧾" onBack={onBack} right={scanBtn}>
    <PagedTiles items={orders} perPage={6} cols={3} empty="No open orders" render={(o) => <Tile key={o.id} emoji="🧾" label={String(o.orderNo)} sub={[o.client, o.styleName].filter(Boolean).join(" · ")} small tone="gray" onClick={() => onPick(o)} />} />
  </Step>;
}

// ---------------------------------------------------------------------------------------------------------------- tally defects by name and severity
/** Tap a defect name to count one, in the severity chosen on the right. The counts show on the tiles. Done hands back one row per name and severity. */
export function DefectTally({ names, title, emoji = "🔍", onBack, onDone, doneLabel = "Done", note }: { names: string[]; title: string; emoji?: string; onBack: () => void; onDone: (rows: Defect[]) => void; doneLabel?: string; note?: string }) {
  const [sev, setSev] = useState<Sev>("Minor"); const [counts, setCounts] = useState<Record<string, number>>({}); const [trail, setTrail] = useState<string[]>([]);
  const add = (n: string) => { const k = n + "|" + sev; setCounts((c) => ({ ...c, [k]: (c[k] || 0) + 1 })); setTrail((t) => [...t, k]); };
  const undo = () => { const k = trail[trail.length - 1]; if (!k) return; setCounts((c) => ({ ...c, [k]: Math.max(0, (c[k] || 0) - 1) })); setTrail((t) => t.slice(0, -1)); };
  const rows: Defect[] = Object.entries(counts).filter(([, q]) => q > 0).map(([k, qty]) => { const [code, severity] = k.split("|"); return { code, severity: severity as Sev, qty }; });
  const by = (s: Sev) => rows.filter((r) => r.severity === s).reduce((a, r) => a + r.qty, 0);
  const of = (n: string) => rows.filter((r) => r.code === n).reduce((a, r) => a + r.qty, 0);
  const sums = <div className="text-right text-lg font-semibold leading-tight" data-testid="tally-sums">{"Critical " + by("Critical") + " · Major " + by("Major") + " · Minor " + by("Minor")}{note && <div className="text-sm font-semibold text-gray-600">{note}</div>}</div>;
  return <Step title={title} emoji={emoji} onBack={onBack} right={sums}>
    <div className="grid h-full min-h-0 grid-cols-[3fr_1fr] gap-3">
      <PagedTiles items={names} perPage={9} cols={3} empty="No defect names are set up" render={(n) => <Tile key={n} emoji={emojiFor(n)} label={n} small tone="amber" badge={of(n)} onClick={() => add(n)} />} />
      <TileGrid cols={1}>
        <Tile emoji="🟡" label="Minor" small tone={sev === "Minor" ? "green" : "gray"} onClick={() => setSev("Minor")} />
        <Tile emoji="🟠" label="Major" small tone={sev === "Major" ? "green" : "gray"} onClick={() => setSev("Major")} />
        <Tile emoji="🔴" label="Critical" small tone={sev === "Critical" ? "green" : "gray"} onClick={() => setSev("Critical")} />
        <Tile emoji="↩️" label="Undo last" small tone="gray" disabled={!trail.length} onClick={undo} />
        <Tile emoji="✅" label={doneLabel} small tone="green" onClick={() => onDone(rows)} />
      </TileGrid>
    </div>
  </Step>;
}

const namesNote = (rows: Defect[]) => rows.map((r) => r.code + " x" + r.qty + " (" + r.severity + ")").join("; ");

// ---------------------------------------------------------------------------------------------------------------- in-line audit
export function InlineFlow({ who, say, onExit }: FlowProps) {
  const [lines, setLines] = useState<any[] | null>(null); const [names, setNames] = useState<string[]>([]); const [line, setLine] = useState<any>(null); const [checked, setChecked] = useState<string | null>(null); const [num, setNum] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => {
    omApi<any>("/config").then((c) => setLines((c.lines || []).filter((l: any) => l.active !== false))).catch((e) => { say(e.message, true); setLines([]); });
    qualityApi<any>("/defect-names").then((x) => setNames(x.names || [])).catch(() => undefined);
  }, []);
  if (!lines) return <Loading />;
  if (!line) return <Step title="Which line?" emoji="🔍" onBack={onExit}><PagedTiles items={lines} perPage={6} cols={3} empty="No lines are set up" render={(l) => <Tile key={l.id} emoji="🧵" label={l.name} tone="gray" onClick={() => setLine(l)} />} /></Step>;
  if (checked === null) return <Step title={line.name + ": how many did you check?"} emoji="🔍" onBack={() => setLine(null)}><NumPad value={num} onChange={setNum} max={4} label="Garments checked" okLabel="Next" onOk={() => (Number(num) > 0 ? setChecked(num) : say("Put in how many you checked.", true))} /></Step>;
  const save = async (defects: Defect[]) => {
    if (!who) { say(needName, true); return; }
    if (busy) return; setBusy(true);
    try {
      const d = withTotals(blankInspection(formDef("inline")!, undefined, { line: line.name, checked: Number(checked), defects, inspector: who, notes: "Recorded on the quality tablet" }));
      d.result = autoResult(d);
      await omApi("/quality/qms/inspections", send("POST", d));
      say(line.name + ": " + d.defective + " defect" + (d.defective === 1 ? "" : "s") + " in " + checked + " checked. " + d.result.toUpperCase(), d.result !== "Pass"); onExit();
    } catch (e: any) { say(e.message, true); } finally { setBusy(false); }
  };
  return <DefectTally names={names} title={line.name + ": what did you find?"} onBack={() => setChecked(null)} onDone={save} doneLabel="Save audit" />;
}

// ---------------------------------------------------------------------------------------------------------------- final AQL audit
export function AqlFlow({ who, say, onExit }: FlowProps) {
  const [order, setOrder] = useState<any>(null); const [num, setNum] = useState(""); const [plan, setPlan] = useState<any>(null); const [names, setNames] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  useEffect(() => { qualityApi<any>("/defect-names").then((x) => setNames(x.names || [])).catch(() => undefined); }, []);
  if (!order) return <OrderPicker say={say} onBack={onExit} onPick={(o) => { setOrder(o); setNum(o.orderedQuantity ? String(o.orderedQuantity) : ""); }} />;
  if (!plan) return <Step title={order.orderNo + ": how many in the lot?"} emoji="📏" onBack={() => setOrder(null)}>
    <NumPad value={num} onChange={setNum} max={6} label="Lot size (garments)" hint={order.orderedQuantity ? "Ordered " + order.orderedQuantity : undefined} okLabel="Next" onOk={async () => { try { setPlan(await qualityApi<any>("/aql/plan?lot=" + Number(num))); } catch (e: any) { say(e.message, true); } }} /></Step>;
  const save = async (rows: Defect[]) => {
    if (!who) { say(needName, true); return; }
    if (busy) return; setBusy(true);
    const sum = (s: Sev) => rows.filter((r) => r.severity === s).reduce((a, r) => a + r.qty, 0);
    try {
      const r = await qualityApi<any>("/aql", send("POST", { orderId: Number(order.id), lotSize: Number(num), critical: sum("Critical"), major: sum("Major"), minor: sum("Minor"), notes: namesNote(rows).slice(0, 400), inspector: who, by: who }));
      const fail = r.result !== "pass";
      say(r.auditNo + " " + order.orderNo + ": " + String(r.result).toUpperCase() + (r.blocksShipment ? ". Held from shipping until it passes." : ""), fail); onExit();
    } catch (e: any) { say(e.message, true); } finally { setBusy(false); }
  };
  return <DefectTally names={names} title={order.orderNo + ": check " + plan.sample + " garments"} emoji="📏" onBack={() => setPlan(null)} onDone={save} doneLabel="Save audit" note={"Allowed: critical 0, major " + plan.acMajor + ", minor " + plan.acMinor} />;
}

// ---------------------------------------------------------------------------------------------------------------- measurements
/** A number pad that has a decimal point, because a measurement is often 52.5 and the shared NumPad has none. */
function MeasurePad({ value, onChange, onOk, label, hint, flag }: { value: string; onChange: (v: string) => void; onOk: () => void; label: string; hint?: string; flag: boolean | null }) {
  const press = (k: string) => {
    if (value.length >= 7) return;
    if (k === ".") { if (value.includes(".")) return; onChange(value === "" ? "0." : value + "."); return; }
    onChange(value === "0" ? k : value + k);
  };
  const key = "rounded-2xl border-4 border-gray-300 bg-white text-4xl font-semibold active:bg-gray-200";
  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-testid="measure-pad">
      <div className={"flex shrink-0 items-center justify-between rounded-2xl border-4 px-5 py-2 " + (flag === false ? "border-red-600 bg-red-50" : flag ? "border-green-600 bg-green-50" : "border-gray-300 bg-white")}>
        <div className="text-lg font-semibold text-gray-600">{label}{hint && <div className="text-sm font-normal text-gray-500">{hint}</div>}</div>
        <div className="flex items-center gap-4"><div className={"text-2xl font-semibold " + (flag === false ? "text-red-700" : "text-green-700")}>{flag === null ? "" : flag ? "In tolerance" : "OUT of tolerance"}</div><div className="text-6xl font-semibold tabular-nums" data-testid="measure-value">{value === "" ? "0" : value}</div></div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-3 gap-2" style={{ gridAutoRows: "minmax(0, 1fr)" }}>
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0"].map((k) => <button key={k} type="button" className={key} onClick={() => press(k)} data-testid={"mkey-" + k}>{k}</button>)}
        <button type="button" className={key + " text-3xl"} onClick={() => onChange(value.slice(0, -1))} aria-label="Delete the last number">⌫</button>
      </div>
      <button type="button" className="h-16 shrink-0 rounded-2xl border-4 border-green-700 bg-green-600 text-3xl font-semibold text-white active:bg-green-700 disabled:opacity-40" disabled={value === "" || value === "."} onClick={onOk} data-testid="mkey-ok"><span className="inline-flex items-center justify-center gap-2"><Pic e="✅" className="h-8 w-8" />Save</span></button>
    </div>
  );
}

export function MeasureFlow({ who, say, onExit }: FlowProps) {
  const [order, setOrder] = useState<any>(null); const [sizes, setSizes] = useState<string[] | null>(null); const [size, setSize] = useState(""); const [spec, setSpec] = useState<any>(null);
  const [vals, setVals] = useState<Record<number, string>>({}); const [cur, setCur] = useState<any>(null); const [num, setNum] = useState(""); const [busy, setBusy] = useState(false);
  const inTol = (p: any, v: string) => { if (v === "" || p.target === null) return null; const n = Number(v); return n >= p.target - p.tolMinus - 0.0001 && n <= p.target + p.tolPlus + 0.0001; };
  const reset = () => { setOrder(null); setSizes(null); setSize(""); setSpec(null); setVals({}); setCur(null); };
  const pickOrder = async (o: any) => {
    try { const s = await qualityApi<any>("/measurements/spec?orderId=" + o.id); if (!s.sizes.length) { say(o.orderNo + ": its style has no measurements to check against.", true); return; } setOrder(o); setSizes(s.sizes); } catch (e: any) { say(e.message, true); }
  };
  const pickSize = async (z: string) => { try { setSpec(await qualityApi<any>("/measurements/spec?orderId=" + order.id + "&size=" + encodeURIComponent(z))); setSize(z); setVals({}); } catch (e: any) { say(e.message, true); } };
  if (!order) return <OrderPicker say={say} onBack={onExit} onPick={pickOrder} />;
  if (!size || !spec) return <Step title={order.orderNo + ": which size?"} emoji="📏" onBack={reset}><PagedTiles items={sizes || []} perPage={6} cols={3} empty="No sizes" render={(z) => <Tile key={z} emoji="👕" label={z} tone="gray" onClick={() => pickSize(z)} />} /></Step>;
  const points: any[] = spec.points.filter((p: any) => p.target !== null); const done = points.filter((p) => vals[p.id] !== undefined && vals[p.id] !== "").length;
  if (cur) return <Step title={cur.name} emoji="📏" onBack={() => setCur(null)}><MeasurePad value={num} onChange={setNum} label={"Measured, size " + size} hint={"Target " + cur.target + ", allowed " + (cur.target - cur.tolMinus).toFixed(1) + " to " + (cur.target + cur.tolPlus).toFixed(1)} flag={inTol(cur, num)} onOk={() => { setVals({ ...vals, [cur.id]: num }); setCur(null); }} /></Step>;
  const save = async () => {
    if (!who) { say(needName, true); return; }
    if (busy) return; setBusy(true);
    try {
      const r = await qualityApi<any>("/measurements", send("POST", { orderId: Number(order.id), size, by: who, readings: points.filter((p) => vals[p.id] !== undefined && vals[p.id] !== "").map((p) => ({ specPointId: p.id, value: vals[p.id] })) }));
      say(order.orderNo + " size " + size + ": " + r.points + " measured, " + (r.outOfTolerance ? r.outOfTolerance + " out of tolerance" : "all in tolerance"), r.outOfTolerance > 0); onExit();
    } catch (e: any) { say(e.message, true); } finally { setBusy(false); }
  };
  const saveBtn = <button type="button" className="h-full rounded-2xl border-4 border-green-700 bg-green-600 px-6 text-xl font-semibold text-white disabled:opacity-40" disabled={!done} onClick={save} data-testid="measure-save"><span className="inline-flex items-center gap-2"><Pic e="✅" className="h-6 w-6" />{"Save (" + done + " of " + points.length + ")"}</span></button>;
  return <Step title={order.orderNo + " · size " + size} emoji="📏" onBack={() => setSize("")} right={saveBtn}>
    <PagedTiles items={points} perPage={6} cols={3} empty="No points with a target for this size" render={(p) => { const v = vals[p.id]; const f = v !== undefined ? inTol(p, v) : null;
      return <Tile key={p.id} emoji="📏" label={p.name} small tone={f === null ? "gray" : f ? "green" : "red"} sub={v !== undefined && v !== "" ? v + (f ? " in" : " OUT") : "target " + p.target + " (" + (p.target - p.tolMinus).toFixed(1) + " to " + (p.target + p.tolPlus).toFixed(1) + ")"} onClick={() => { setCur(p); setNum(vals[p.id] ?? ""); }} />; }} />
  </Step>;
}

// ---------------------------------------------------------------------------------------------------------------- fit and pre-production approvals
export function ApprovalFlow({ who, say, onExit }: FlowProps) {
  const [order, setOrder] = useState<any>(null); const [steps, setSteps] = useState<any[] | null>(null); const [step, setStep] = useState<any>(null); const [out, setOut] = useState<"" | "resubmit" | "fail">(""); const [reasons, setReasons] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  const [details, setDetails] = useState<Record<string, string>>({});
  useEffect(() => { omApi<any[]>("/quality/qms/records/reasons").then((r) => setReasons(r.map((x) => String(x.reason)).filter(Boolean))).catch(() => undefined); }, []);
  const pickOrder = async (o: any) => {
    try {
      const [cfg, det] = await Promise.all([omApi<any>("/config"), omApi<any>("/cp-details")]);
      const v = cfg.orderVersion ? cfg.orderVersion[String(o.id)] : undefined; const list: any[] = (v != null && cfg.versions && cfg.versions[String(v)]) || cfg.steps || [];
      const mine = list.filter((s) => s.needsOutcome && /^(fit|pps)$/i.test(String(s.stem).trim()));
      if (!mine.length) { say("This order has no fit or pre-production approval step.", true); return; }
      const m: Record<string, string> = {}; for (const d of det.steps || []) if (String(d.orderId) === String(o.id) && d.outcome) m[d.stepKey] = d.outcome;
      setDetails(m); setSteps(mine); setOrder(o);
    } catch (e: any) { say(e.message, true); }
  };
  const save = async (outcome: "pass" | "resubmit" | "fail", why?: string) => {
    if (!who) { say(needName, true); return; }
    if (busy) return; setBusy(true);
    try {
      const o = encodeURIComponent(String(order.id)), k = encodeURIComponent(step.key);
      await omApi("/cp-details/step/" + o + "/" + k, send("PUT", { outcome, failReason: why || null }));
      await omApi("/critical-path/" + o + "/" + k, send("PUT", { actualDate: iso(new Date()) }));
      say(order.orderNo + " " + step.name + ": " + (outcome === "pass" ? "approved" : outcome === "resubmit" ? "sent back to resubmit" : "rejected"), outcome !== "pass"); onExit();
    } catch (e: any) { say(e.message, true); } finally { setBusy(false); }
  };
  if (!order || !steps) return <OrderPicker say={say} onBack={onExit} onPick={pickOrder} />;
  if (!step) return <Step title={order.orderNo + ": which approval?"} emoji="👍" onBack={() => { setOrder(null); setSteps(null); }}>
    <PagedTiles items={steps} perPage={6} cols={3} render={(s) => <Tile key={s.key} emoji="👍" label={s.name} sub={details[s.key] ? "Now: " + details[s.key] : "Not decided"} small tone="gray" onClick={() => setStep(s)} />} /></Step>;
  if (out) return <Step title={(out === "fail" ? "Reject" : "Resubmit") + ": what was wrong?"} emoji={out === "fail" ? "👎" : "🔄"} onBack={() => setOut("")}>
    <PagedTiles items={reasons} perPage={9} cols={3} empty="No reasons are set up" render={(r) => <Tile key={r} emoji={emojiFor(r)} label={r} small tone="amber" onClick={() => save(out, r)} />} /></Step>;
  return <Step title={order.orderNo + " · " + step.name} emoji="👍" onBack={() => setStep(null)}>
    <TileGrid cols={3}><Tile emoji="👍" label="Approve" tone="green" onClick={() => save("pass")} /><Tile emoji="🔄" label="Resubmit" sub="Changes needed, say why" tone="amber" onClick={() => setOut("resubmit")} /><Tile emoji="👎" label="Reject" sub="Say why" tone="red" onClick={() => setOut("fail")} /></TileGrid>
  </Step>;
}

