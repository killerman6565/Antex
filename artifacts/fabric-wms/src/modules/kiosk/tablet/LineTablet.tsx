import { useEffect, useState } from "react";
import { api } from "@/modules/robot/lib/api";
import { queueingFetch } from "@/lib/offlineQueue";
import { cfgForDay, todayStr, type Config, type DayData } from "@/modules/robot/lib/calc";
import { useProductionDay } from "@/modules/robot/lib/useProductionDay";
import { TARGET_REASON, hourReasonsOf, lostReasonsOf, needsReason } from "@/modules/robot/lib/losses";
import { parseBundleScan } from "@/lib/bundlePrint";
import { maintenanceApi, qualityApi, rootApi, send } from "@/lib/erpApi";
import { useLang } from "@/lib/i18n";
import { useJobSummary } from "@/components/JobSummaryCard";
import Morning from "@/modules/robot/pages/Morning";
import { Tile, TileGrid, PagedTiles, NumPad, ScanPanel, Done, Step, emojiFor, useClock } from "@/modules/kiosk/tablet/ui";
import { Pic, PrevIcon, NextIcon } from "@/modules/kiosk/tablet/pic";
import { needName } from "@/modules/kiosk/tablet/common";

// A sewing line's tablet. Nine big buttons on one screen; each one opens a short run of one-decision screens and ends with a green tick. Nothing scrolls and nothing is typed except by a scanner.
type Screen = "home" | "hour" | "why" | "stop" | "broke" | "brokeWhy" | "on" | "off" | "offRej" | "offWhy" | "change" | "call" | "who" | "check" | "start";
const hhmm = () => { const d = new Date(); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };

export default function LineTablet({ station, who, onHome, setHomeHandler }: { station: any; who: string; onHome: () => void; setHomeHandler: (fn: (() => void) | null) => void }) {
  const lineId: string = station.lineId; const { t } = useLang();
  const [date, setDate] = useState(todayStr());
  const [cfg, setCfg] = useState<Config | null>(null); const [day, setDay] = useState<DayData | null>(null);
  const [screen, setScreen] = useState<Screen>("home"); const [done, setDone] = useState<{ text: string; error?: boolean } | null>(null);
  useProductionDay(cfg, date, (d) => setDate(d), true, lineId);
  const load = () => Promise.all([api<Config>("/config"), api<DayData>("/day?date=" + date)]).then(([c, d]) => { setCfg(c); setDay(d); }).catch((e) => setDone({ text: e.message, error: true }));
  useEffect(() => { load(); }, [date]);
  const tick = useClock(60000); void tick;
  // The home button in the frame goes one step back to the tiles, and only leaves when already there.
  useEffect(() => { setHomeHandler(screen === "home" ? null : () => setScreen("home")); return () => setHomeHandler(null); }, [screen]);
  const line = cfg ? cfg.lines.find((l) => l.id === lineId) : null;
  const dcfg = cfg ? cfgForDay(cfg, date) : null; const slots = dcfg ? dcfg.slots : [];
  const mine = (day ? day.scores : []).filter((s) => s.lineId === lineId); const scored = new Map(mine.map((s) => [s.slotId, s.value]));
  const total = mine.reduce((a, s) => a + (Number(s.value) || 0), 0);
  const target = day && day.targets && day.targets[lineId] ? Math.round((day.targets[lineId] as any).target) : null;
  const short = typeof window !== "undefined" && window.innerHeight < 700;
  const finish = (text: string, error?: boolean) => { setDone({ text, error }); if (!error) setScreen("home"); load(); };
  if (!cfg || !line) return <div className="flex h-full items-center justify-center text-3xl text-gray-500">{t("Loading…")}</div>;
  const shell = (children: React.ReactNode) => <>{children}{done && <Done text={done.text} error={done.error} onDone={() => setDone(null)} />}</>;

  if (screen === "home") return shell(
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className={"flex shrink-0 items-center gap-4 rounded-2xl border-4 border-gray-300 bg-white px-5 " + (short ? "h-20" : "h-24")} data-testid="line-strip">
        <Pic e="🧵" className="h-12 w-12" />
        <div className="flex-1"><div className="text-3xl font-semibold" data-testid="line-name">{line.name}</div><div className="text-lg text-gray-600">{target !== null ? t("About " + target + " an hour") : ""}{day && day.targetSource && target !== null ? <span className={"ml-2 text-base " + (day.targetSource[lineId] === "setup" ? "text-green-700" : "text-amber-700")} data-testid="line-target-source">{day.targetSource[lineId] === "setup" ? "from today's balance" : "fixed pace: press Start your lines"}</span> : null}</div></div>
        <div className="text-right"><div className="text-sm font-semibold  text-gray-500">{t("Made today")}</div><div className="text-5xl font-semibold tabular-nums" data-testid="line-total">{total}</div></div>
      </div>
      <JobStrip lineId={lineId} />
      <div className="min-h-0 flex-1"><TileGrid cols={4}>
        <Tile small emoji="🧵" label="Hour score" sub={short ? undefined : "How many this hour"} tone="green" onClick={() => setScreen("hour")} />
        <Tile small emoji="⛔" label="Stopped" sub={short ? undefined : "We are not sewing"} tone="amber" onClick={() => setScreen("stop")} />
        <Tile small emoji="🔧" label="Machine broke" sub={short ? undefined : "Call the mechanic"} tone="red" onClick={() => setScreen("broke")} />
        <Tile small emoji="📥" label="Bundle ON" sub={short ? undefined : "Scan a ticket"} tone="blue" onClick={() => setScreen("on")} />
        <Tile small emoji="📤" label="Bundle OFF" sub={short ? undefined : "Finished, scan it"} tone="blue" onClick={() => setScreen("off")} />
        <Tile small emoji="🔄" label="Changeover" sub={short ? undefined : "New job on the line"} tone="gray" onClick={() => setScreen("change")} />
        <Tile small emoji="🌅" label="Start your lines" sub={short ? undefined : "Roll call and share the people"} tone="green" onClick={() => setScreen("start")} />
        <Tile small emoji="🧑‍🏭" label="Who is here" sub={short ? undefined : "People on the line today"} tone="gray" onClick={() => setScreen("who")} />
        <Tile small emoji="📋" label="Machine check" sub={short ? undefined : "Start of shift"} tone="gray" onClick={() => setScreen("check")} />
        <Tile small emoji="📞" label="Call someone" sub={short ? undefined : "Supervisor, stores…"} tone="gray" onClick={() => setScreen("call")} />
        <Tile small emoji="📺" label="Line board" sub={short ? undefined : "See how we are doing"} tone="gray" onClick={() => window.open("/robot/tv", "_blank")} />
        <Tile small emoji="📋" label="More" sub={short ? undefined : "The full page"} tone="gray" onClick={() => { window.location.assign(window.location.pathname + "?full=1"); }} />
      </TileGrid></div>
    </div>,
  );

  if (screen === "hour" || screen === "why") return shell(<HourScore cfg={cfg} date={date} lineId={lineId} slots={slots} scored={scored} stage={screen} setStage={setScreen} onSaved={finish} />);
  if (screen === "stop") return shell(<Stopped cfg={cfg} date={date} lineId={lineId} onBack={() => setScreen("home")} finish={finish} />);
  if (screen === "broke" || screen === "brokeWhy") return shell(<Broke lineId={lineId} who={who} onBack={() => setScreen("home")} finish={finish} />);
  if (screen === "on" || screen === "off" || screen === "offRej" || screen === "offWhy") return shell(<Bundles mode={screen === "on" ? "on" : "off"} who={who} onBack={() => setScreen("home")} finish={finish} />);
  if (screen === "change") return shell(<Changeover lineId={lineId} date={date} onBack={() => setScreen("home")} finish={finish} />);
  if (screen === "start") return <div className="h-full overflow-y-auto rounded-2xl bg-white"><Morning kiosk onBack={() => { setScreen("home"); load(); }} /></div>;
  if (screen === "who") return shell(<WhoHere lineId={lineId} lineName={line.name} date={date} onBack={() => setScreen("home")} finish={finish} who={who} onStart={() => setScreen("start")} />);
  if (screen === "check") return shell(<MachineCheck lineId={lineId} date={date} who={who} onBack={() => setScreen("home")} finish={finish} />);
  return shell(<CallScreen lineId={lineId} stationId={String(station.id)} who={who} onBack={() => setScreen("home")} finish={finish} />);
}

// ---------------------------------------------------------------------------------------------------------------- the hour's score
function HourScore({ cfg, date, lineId, slots, scored, stage, setStage, onSaved }: { cfg: Config; date: string; lineId: string; slots: any[]; scored: Map<string, any>; stage: Screen; setStage: (s: Screen) => void; onSaved: (t: string, e?: boolean) => void }) {
  const first = slots.find((s) => !scored.has(s.id)) || slots[slots.length - 1];
  const [slotId, setSlotId] = useState<string>(first ? first.id : ""); const [units, setUnits] = useState(""); const [ask, setAsk] = useState<{ slot: string; label: string; units: number; target: number } | null>(null); const [lostFor, setLostFor] = useState<string | null>(null);
  const idx = Math.max(0, slots.findIndex((s) => s.id === slotId)); const slot = slots[idx];
  useEffect(() => { setUnits(scored.has(slotId) && scored.get(slotId) !== null ? String(scored.get(slotId)) : ""); }, [slotId]);
  const save = async () => {
    try {
      const saved: any = await api("/score", { method: "PUT", body: JSON.stringify({ date, lineId, slotId, value: Number(units) }) });
      if (saved && saved.queued) { onSaved("No signal. Saved on this tablet, it will be sent later."); return; }
      const fresh = await api<DayData>("/day?date=" + date);
      const t = fresh.targets && fresh.targets[lineId] ? (fresh.targets[lineId] as any).target * ((slot.minutes === undefined ? 60 : slot.minutes) / 60) : 0;
      if (t > 0 && needsReason(Number(units) / t, cfg)) { setAsk({ slot: slotId, label: slot.label, units: Number(units), target: Math.round(t) }); setStage("why"); return; }
      onSaved(units + " saved for " + slot.label);
    } catch (e: any) { onSaved(e.message, true); }
  };
  const why = async (reason: string) => { if (!ask) return; try { await api("/losses/hours", { method: "PUT", body: JSON.stringify({ date, lineId, slotId: ask.slot, reason }) }); if (reason !== TARGET_REASON) { setLostFor(reason); return; } onSaved(ask.units + " saved. Thank you."); } catch (e: any) { onSaved(e.message, true); } };
  if (stage === "why" && ask && lostFor) return <LostHour date={date} lineId={lineId} reason={lostFor} onDone={(t, e) => onSaved(t || ask.units + " saved. Thank you.", e)} />;
  if (stage === "why" && ask) return (
    <Step title={"Only " + ask.units + " of about " + ask.target + ". Why?"} emoji="🤔" onBack={() => onSaved(ask.units + " saved for " + ask.label)}>
      <PagedTiles items={hourReasonsOf(cfg)} perPage={9} render={(r) => <Tile key={r} emoji={emojiFor(r)} label={r} small tone="amber" onClick={() => why(r)} />} />
    </Step>
  );
  const arrow = "h-full w-20 rounded-2xl border-4 border-gray-300 bg-white text-4xl font-semibold disabled:opacity-30";
  return (
    <Step title="Hour score" emoji="🧵" onBack={() => setStage("home")} right={<div className="flex h-full items-center gap-2">
      <button className={arrow} disabled={idx <= 0} onClick={() => setSlotId(slots[idx - 1].id)} aria-label="Earlier hour"><PrevIcon /></button>
      <div className="w-44 text-center text-2xl font-semibold" data-testid="hour-label">{slot ? slot.label : ""}{slot && scored.has(slot.id) ? <Pic e="✓" className="ml-1 inline h-6 w-6 align-text-bottom" /> : null}</div>
      <button className={arrow} disabled={idx >= slots.length - 1} onClick={() => setSlotId(slots[idx + 1].id)} aria-label="Later hour"><NextIcon /></button></div>}>
      <NumPad value={units} onChange={setUnits} onOk={save} okLabel="Save" label="Garments made this hour" />
    </Step>
  );
}

// After a reason for a short hour: how many minutes it cost and how many operators it affected, so End of shift and the cost of lost time fill in by themselves.
// The server adds the stop to the day's record (POST /losses/events). Skip leaves it out.
function LostHour({ date, lineId, reason, onDone }: { date: string; lineId: string; reason: string; onDone: (t: string, e?: boolean) => void }) {
  const [mins, setMins] = useState(""); const [ops, setOps] = useState(""); const [stage, setStage] = useState<"mins" | "ops">("mins"); const [lineOps, setLineOps] = useState(0); const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ rows: { lineId: string; operators: number }[] }>("/ext/dash?from=" + date + "&to=" + date).then((r) => { const x = r.rows.find((y) => y.lineId === lineId); setLineOps(x && x.operators > 0 ? x.operators : 0); }).catch(() => setLineOps(0)); }, [date, lineId]);
  const save = async () => {
    const m = Number(mins), o = Math.max(1, Number(ops) || 1); if (!(m > 0) || busy) return; setBusy(true);
    try { await api("/losses/events", { method: "POST", body: JSON.stringify({ day: date, lineId, reason, minutes: m, operators: o }) }); onDone(reason + ": " + m + " minutes added" + (o > 1 ? " for " + o + " operators" : "") + "."); } catch (e: any) { onDone("Not saved. " + (e.message || "No signal?"), true); }
    setBusy(false);
  };
  const skip = <button type="button" onClick={() => onDone("")} className="h-12 rounded-xl border-4 border-gray-300 bg-white px-5 text-lg font-semibold active:bg-gray-100" data-testid="lost-skip">Skip</button>;
  if (stage === "ops") return <Step title={"How many operators lost time to " + reason.toLowerCase() + "?"} emoji={emojiFor(reason)} onBack={() => setStage("mins")} right={skip}><NumPad value={ops} onChange={setOps} max={3} okLabel="Save" okDisabled={!(Number(ops) > 0) || busy} onOk={save} label="Operators affected" /></Step>;
  return <Step title={reason + ": how many minutes?"} emoji={emojiFor(reason)} onBack={() => onDone("")} right={skip}><NumPad value={mins} onChange={setMins} max={4} okLabel="Next" okDisabled={!(Number(mins) > 0)} onOk={() => { setOps(lineOps ? String(lineOps) : "1"); setStage("ops"); }} label="Minutes lost" hint="Added to today's lost time for this line" /></Step>;
}

// ---------------------------------------------------------------------------------------------------------------- stopped
function Stopped({ cfg, date, lineId, onBack, finish }: { cfg: Config; date: string; lineId: string; onBack: () => void; finish: (t: string, e?: boolean) => void }) {
  const [rows, setRows] = useState<any[] | null>(null); const now = useClock(15000);
  const load = () => api<{ rows: any[] }>("/downtime?date=" + date + "&lineId=" + encodeURIComponent(lineId)).then((r) => setRows(r.rows)).catch((e) => finish(e.message, true));
  useEffect(() => { load(); }, []);
  if (!rows) return <div className="flex h-full items-center justify-center text-3xl text-gray-500">Loading…</div>;
  const open = rows.filter((x) => x.open);
  if (open.length) return (
    <Step title="We are stopped" emoji="⛔" onBack={onBack}>
      <div className="flex h-full flex-col gap-3">{open.map((x) => <div key={x.id} className="flex min-h-0 flex-1 flex-col gap-3 rounded-3xl border-4 border-amber-500 bg-amber-50 p-4">
        <div className="flex items-center gap-3 text-4xl font-semibold"><Pic e={emojiFor(x.reason)} className="h-10 w-10" />{x.reason}</div>
        <div className="text-3xl text-gray-700">{Math.max(0, Math.floor((now - new Date(x.startedAt).getTime()) / 60000))} minutes so far</div>
        <div className="min-h-0 flex-1"><Tile emoji="▶️" label="We are sewing again" tone="green" onClick={async () => { try { await api("/downtime/" + x.id + "/stop", { method: "POST" }); finish("Stopped for " + Math.max(1, Math.floor((Date.now() - new Date(x.startedAt).getTime()) / 60000)) + " minutes. Back to work."); } catch (e: any) { finish(e.message, true); } }} /></div>
      </div>)}</div>
    </Step>
  );
  const names = lostReasonsOf(cfg).map((r) => r.reason);
  return (
    <Step title="Why are we stopped?" emoji="⛔" onBack={onBack}>
      <PagedTiles items={names} perPage={9} render={(r) => <Tile key={r} emoji={emojiFor(r)} label={r} small tone="amber" onClick={async () => { try { await api("/downtime/start", { method: "POST", body: JSON.stringify({ lineId, reason: r, date }) }); finish("The clock is running. Touch Stopped when you are sewing again."); } catch (e: any) { finish(e.message, true); } }} />} />
    </Step>
  );
}

// ---------------------------------------------------------------------------------------------------------------- machine broke
function Broke({ lineId, who, onBack, finish }: { lineId: string; who: string; onBack: () => void; finish: (t: string, e?: boolean) => void }) {
  const [machines, setMachines] = useState<any[] | null>(null); const [reasons, setReasons] = useState<any[]>([]); const [machine, setMachine] = useState<any>(null);
  useEffect(() => { maintenanceApi<any[]>("/machines?status=in_service&lineId=" + encodeURIComponent(lineId)).then(setMachines).catch((e) => finish(e.message, true)); maintenanceApi<any>("/lookups").then((l) => setReasons(l.reasons || [])).catch(() => undefined); }, []);
  if (!machines) return <div className="flex h-full items-center justify-center text-3xl text-gray-500">Loading…</div>;
  if (!machine) return (
    <Step title="Which machine?" emoji="🔧" onBack={onBack}>
      <PagedTiles items={machines} perPage={9} empty="No machines on this line" render={(m) => <Tile key={m.id} emoji="🪡" label={m.assetNo} sub={m.typeName} small tone="gray" onClick={() => setMachine(m)} />} />
    </Step>
  );
  return (
    <Step title={machine.assetNo + ": what is wrong?"} emoji="🔧" onBack={() => setMachine(null)}>
      <PagedTiles items={reasons} perPage={9} render={(r) => <Tile key={r.id} emoji={emojiFor(r.name)} label={r.name} small tone="red" onClick={async () => { try { const b = await maintenanceApi<any>("/breakdowns", send("POST", { machineId: machine.id, reasonId: r.id, operator: who, operatorsAffected: 1, ...(r.code === "OTHER" ? { comment: "Reported from the line tablet" } : {}) })); finish(b.brNo + " sent. The mechanic knows."); } catch (e: any) { finish(e.message, true); } }} />} />
    </Step>
  );
}

// ---------------------------------------------------------------------------------------------------------------- bundles on and off
function Bundles({ mode, who, onBack, finish }: { mode: "on" | "off"; who: string; onBack: () => void; finish: (t: string, e?: boolean) => void }) {
  const [pending, setPending] = useState<any>(null); const [rework, setRework] = useState("0"); const [rej, setRej] = useState("0"); const [names, setNames] = useState<string[]>([]);
  const [step, setStep] = useState<"choose" | "reworkPad" | "rejPad" | "reworkWhy" | "rejWhy">("choose"); const [reworkWhy, setReworkWhy] = useState("");
  // The defects found in sewing: one list for the whole factory, edited in Settings, Reason lists.
  useEffect(() => { rootApi<any>("/reasons?kind=defect").then((j) => setNames((j.reasons || []).filter((x: any) => x.active !== false).map((x: any) => x.name))).catch(() => undefined); }, []);
  const scan = async (raw: string) => {
    const p = parseBundleScan(raw);
    if (!p || !p.runId) { finish("That is not a bundle ticket. Scan the whole ticket.", true); return; }
    try {
      const run = await api<any>("/bundles/" + p.runId); const b = run.bundles.find((x: any) => x.no === p.no);
      if (!b) { finish("Bundle " + String(p.no).padStart(3, "0") + " is not in that run.", true); return; }
      if (mode === "on") { const r = await api<any>("/bundles/" + p.runId + "/scan", { method: "POST", body: JSON.stringify({ no: p.no, event: "on" }) }); finish(r.already ? "Bundle " + String(p.no).padStart(3, "0") + " was already ON the line." : "Bundle " + String(p.no).padStart(3, "0") + " is ON the line."); return; }
      setPending({ runId: p.runId, no: p.no, qty: b.qty, size: b.size }); setRework("0"); setRej("0"); setReworkWhy(""); setStep("choose");
    } catch (e: any) { finish(e.message, true); }
  };
  const off = async (rw: number, r: number, rwReason: string, rejReason: string) => {
    try {
      await api("/bundles/" + pending.runId + "/scan", { method: "POST", body: JSON.stringify({ no: pending.no, event: "off", rejects: r, reworks: rw, perfects: pending.qty - r, sorter: who }) });
      const log = (qty: number, kind: string, reason: string) => qualityApi("/bundle-rejects", send("POST", { runId: pending.runId, bundleNo: pending.no, qty, reason, kind, stage: "line", operator: who }));
      if (rw > 0) await log(rw, "rework", rwReason);
      if (r > 0) await log(r, "reject", rejReason);
      finish("Bundle " + String(pending.no).padStart(3, "0") + " is OFF: " + (pending.qty - r - rw) + " good" + (rw ? ", " + rw + " rework" : "") + (r ? ", " + r + " reject" + (r === 1 ? "" : "s") : ""));
    } catch (e: any) { finish(e.message, true); }
  };
  if (!pending) return <Step title={mode === "on" ? "Bundle ON the line" : "Bundle OFF the line"} emoji={mode === "on" ? "📥" : "📤"} onBack={onBack}><ScanPanel prompt="Scan the bundle ticket" emoji="🏷️" /* eslint-disable-line */ onScan={scan} /></Step>;
  const head = "Bundle " + String(pending.no).padStart(3, "0") + " · size " + pending.size + " · " + pending.qty + " garments";
  const rw = Number(rework) || 0; const rj = Number(rej) || 0;
  const done = (rwReason: string, rejReason: string) => off(rw, rj, rwReason, rejReason);
  if (step === "rejWhy") return (
    <Step title={rj + " reject" + (rj === 1 ? "" : "s") + ". What was wrong?"} emoji="👎" onBack={() => setStep("rejPad")}>
      <PagedTiles items={names} perPage={9} render={(n) => <Tile key={n} emoji={emojiFor(n)} label={n} small tone="red" onClick={() => done(reworkWhy, n)} />} />
    </Step>
  );
  if (step === "reworkWhy") return (
    <Step title={rw + " for rework. What was wrong?"} emoji="🔧" onBack={() => setStep("rejPad")}>
      <PagedTiles items={names} perPage={9} render={(n) => <Tile key={n} emoji={emojiFor(n)} label={n} small tone="amber" onClick={() => { setReworkWhy(n); if (rj > 0) setStep("rejWhy"); else done(n, ""); }} />} />
    </Step>
  );
  if (step === "rejPad") return (
    <Step title="Rejects: how many?" emoji="👎" onBack={() => setStep("reworkPad")}>
      <NumPad value={rej} onChange={setRej} onOk={() => (rw + rj > pending.qty ? finish("Rework and rejects together are more than the " + pending.qty + " in the bundle.", true) : rw > 0 ? setStep("reworkWhy") : rj > 0 ? setStep("rejWhy") : done("", ""))} okLabel={rw + rj > 0 ? "Next" : "Save"} label={"Rejects: garments that cannot be used (bundle " + String(pending.no).padStart(3, "0") + ")"} max={3} />
    </Step>
  );
  if (step === "reworkPad") return (
    <Step title="Rework: how many?" emoji="🔧" onBack={() => setStep("choose")}>
      <NumPad value={rework} onChange={setRework} onOk={() => (rw > pending.qty ? finish("There are only " + pending.qty + " in the bundle.", true) : setStep("rejPad"))} okLabel="Next" label={"Rework: garments that need fixing (bundle " + String(pending.no).padStart(3, "0") + ")"} max={3} />
    </Step>
  );
  return (
    <Step title={head} emoji="📤" onBack={() => setPending(null)}>
      <TileGrid cols={2}>
        <Tile emoji="👍" label="All good" sub="Take it off the line" tone="green" onClick={() => off(0, 0, "", "")} />
        <Tile emoji="🔧" label="Rework or rejects" sub="Count them" tone="amber" onClick={() => setStep("reworkPad")} />
      </TileGrid>
    </Step>
  );
}

// The job on this line, as bars: how far it has got from cut to packed, and whether it will be on time. The job is the one on the line's latest bundle run.
const STAGES: [string, string][] = [["cut", "Cut"], ["online", "On the line"], ["offline", "Sewn"], ["examined", "Examined"], ["packed", "Packed"]];
const STATE_WORD: Record<string, string> = { on_track: "On track", at_risk: "At risk", late: "Late", delivered: "Delivered", no_date: "No delivery date" };
function JobStrip({ lineId }: { lineId: string }) {
  const [job, setJob] = useState<JobOnLine | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const r = await api<{ runs: any[] }>("/bundles");
      const mine = r.runs.filter((x) => x.lineId === lineId && x.orderNo);
      const run = mine.find((x) => x.offLine < x.bundles) || mine[0];
      if (!run) return;
      const orders = await fetch("/api/om/orders?scope=recent").then((x) => (x.ok ? x.json() : []));
      const o = (Array.isArray(orders) ? orders : []).find((x: any) => x.orderNo === run.orderNo);
      if (live && o) setJob({ id: String(o.id), orderNo: run.orderNo, style: run.style, on: run.bundles ? Math.round((run.onLine / run.bundles) * 100) : 0, off: run.bundles ? Math.round((run.offLine / run.bundles) * 100) : 0 });
    })().catch(() => undefined);
    return () => { live = false; };
  }, [lineId]);
  return job ? <JobStripBody job={job} /> : null;
}
// The bars for on the line and sewn come from this run's bundle scans, so they move as soon as a ticket is scanned; the rest come from the job.
type JobOnLine = { id: string; orderNo: string; style: string; on: number; off: number };
function JobStripBody({ job }: { job: JobOnLine }) {
  const { data } = useJobSummary(job.id);
  if (!data) return null;
  const tone = data.state === "late" ? "text-red-700" : data.state === "at_risk" ? "text-amber-800" : "text-green-800";
  return (
    <div className="shrink-0 rounded-2xl border-4 border-gray-300 bg-white px-4 py-1.5" data-testid="job-strip">
      <div className="flex items-baseline justify-between gap-3">
        <div className="text-xl font-semibold">{job.orderNo} <span className="text-base font-normal text-gray-600">{job.style}</span></div>
        <div className={"text-base font-semibold " + tone}>{STATE_WORD[data.state] || data.state}{data.state === "late" && data.daysLate > 0 ? ", " + data.daysLate + " day" + (data.daysLate === 1 ? "" : "s") : ""}</div>
      </div>
      <div className="mt-1 grid grid-cols-5 gap-3">
        {STAGES.map(([k, l]) => {
          const p = data.progress.find((x) => x.stage === k); const total = Math.max(1, data.units.ordered || (p ? p.total : 0) || 1);
          const pct = k === "online" ? job.on : k === "offline" ? job.off : Math.min(100, Math.round(((p ? p.done : 0) / total) * 100));
          return (
            <div key={k}>
              <div className="flex justify-between text-sm text-gray-600"><span>{l}</span><span className="tabular-nums">{pct}%</span></div>
              <div className="h-3 overflow-hidden rounded bg-gray-200"><div className="h-full rounded bg-green-600" style={{ width: pct + "%" }} /></div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------- changeover
// Two taps over the day: start it (pick the new job), then say the line is back up to speed. The minutes in between are the changeover; they go into End of shift.
function Changeover({ lineId, date, onBack, finish }: { lineId: string; date: string; onBack: () => void; finish: (t: string, e?: boolean) => void }) {
  const key = "bma-changeover-" + lineId;
  const [open, setOpen] = useState<{ id: number; startedAt: number; to: string } | null>(() => { try { const j = localStorage.getItem(key); return j ? JSON.parse(j) : null; } catch { return null; } });
  const [orders, setOrders] = useState<any[] | null>(null); const now = useClock(15000);
  useEffect(() => { if (!open) fetch("/api/om/orders?scope=recent").then((r) => (r.ok ? r.json() : [])).then((o) => setOrders(Array.isArray(o) ? o.filter((x: any) => !x.dispatchedDate).slice(0, 60) : [])).catch(() => setOrders([])); }, [open]);
  if (open) return (
    <Step title="Changeover is running" emoji="🔄" onBack={onBack}>
      <div className="flex h-full flex-col gap-3 rounded-3xl border-4 border-blue-500 bg-blue-50 p-4">
        <div className="text-4xl font-semibold">To {open.to}</div><div className="text-3xl text-gray-700">{Math.max(0, Math.floor((now - open.startedAt) / 60000))} minutes so far</div>
        <div className="min-h-0 flex-1"><Tile emoji="🏁" label="We are up to speed" sub="The new job is running well" tone="green" onClick={async () => {
          try { const mins = Math.max(1, Math.round((Date.now() - open.startedAt) / 60000)); await api("/line-changes/" + open.id, { method: "PUT", body: JSON.stringify({ reached70At: hhmm(), minutesLost: mins }) }); try { localStorage.removeItem(key); } catch { /* not kept */ } finish("Changeover took " + mins + " minutes."); } catch (e: any) { finish(e.message, true); }
        }} /></div>
      </div>
    </Step>
  );
  if (!orders) return <div className="flex h-full items-center justify-center text-3xl text-gray-500">Loading…</div>;
  return (
    <Step title="Which job is next?" emoji="🔄" onBack={onBack}>
      <PagedTiles items={orders} perPage={6} cols={3} empty="No jobs to pick" render={(o) => <Tile key={o.id} emoji="👕" label={o.orderNo} sub={(o.styleName || "") + (o.client ? " · " + o.client : "")} small tone="gray" onClick={async () => {
        try { const r = await api<any>("/line-changes", { method: "POST", body: JSON.stringify({ lineId, day: date, toOrderId: String(o.id), actualStart: hhmm(), minutesLost: 0 }) }); const v = { id: r.id, startedAt: Date.now(), to: o.orderNo }; try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* not kept */ } setOpen(v); } catch (e: any) { finish(e.message, true); }
      }} />} />
    </Step>
  );
}

// ---------------------------------------------------------------------------------------------------------------- call someone
function CallScreen({ lineId, stationId, who, onBack, finish }: { lineId: string; stationId: string; who: string; onBack: () => void; finish: (t: string, e?: boolean) => void }) {
  const [types, setTypes] = useState<any[] | null>(null);
  useEffect(() => { rootApi<any[]>("/calls/types").then((t) => setTypes(t.filter((x) => x.active && x.source === "person" && x.key !== "machine_down"))).catch((e) => finish(e.message, true)); }, []);
  if (!types) return <div className="flex h-full items-center justify-center text-3xl text-gray-500">Loading…</div>;
  return (
    <Step title="Who do you need?" emoji="📞" onBack={onBack}>
      <PagedTiles items={types} perPage={9} render={(t) => <Tile key={t.key} emoji={emojiFor(t.label)} label={t.label} small tone="blue" onClick={async () => { try { await rootApi("/calls", send("POST", { type: t.key, lineId, stationId, note: "From the line tablet", by: who })); finish("Sent. They can see it now."); } catch (e: any) { finish(e.message, true); } }} />} />
    </Step>
  );
}

// ---------------------------------------------------------------------------------------------------------------- who is here
// The morning roll call is done once for the whole factory (Production robot, Roll call). This shows who is on this line today and lets the supervisor mark someone absent, or back.
function WhoHere({ lineId, lineName, date, who, onBack, finish, onStart }: { lineId: string; lineName: string; date: string; who: string; onBack: () => void; finish: (t: string, e?: boolean) => void; onStart?: () => void }) {
  const [att, setAtt] = useState<any>(null); const [op, setOp] = useState<any>(null); const [asking, setAsking] = useState(false);
  const load = () => api<any>("/ext/attendance?date=" + date).then(setAtt).catch((e) => finish(e.message, true));
  useEffect(() => { load(); }, []);
  const mark = async (status: string, reason: string) => {
    if (!who) { finish(needName, true); return; }
    try { await api("/ext/attendance", { method: "PUT", body: JSON.stringify({ date, changes: [{ operatorId: op.id, status, reason, note: status === "absent" ? "From the line tablet, by " + who : "" }] }) }); finish(op.name + (status === "absent" ? " is marked absent." : " is back on the roll.")); } catch (e: any) { finish(e.message, true); }
  };
  if (!att) return <div className="flex h-full items-center justify-center text-3xl text-gray-500">Loading…</div>;
  const working = ["present", "late", "moved"];
  // People who are in today but not on any line yet show here too, so this screen works before a balance: tap one to put them on this line.
  const loose: any[] = att.operators.filter((o: any) => working.includes(o.status) && !o.workLineId && o.homeLineId !== lineId);
  const put = async (person: any) => {
    if (!who) { finish(needName, true); return; }
    try { await api("/ext/attendance", { method: "PUT", body: JSON.stringify({ date, changes: [{ operatorId: person.id, status: "moved", lineId }] }) }); finish(person.name + " is on " + lineName + "."); } catch (e: any) { finish(e.message, true); }
  };
  const mine: any[] = att.operators.filter((o: any) => o.workLineId === lineId || o.homeLineId === lineId);
  const here = mine.filter((o) => ["present", "late", "moved"].includes(o.status) && o.workLineId === lineId).length;
  if (op && asking) return (
    <Step title={op.name + ": why absent?"} emoji="🧑‍🏭" onBack={() => setAsking(false)}>
      <PagedTiles items={att.reasons || []} perPage={9} empty="No absence reasons set up" render={(r: any) => <Tile key={r.id} emoji={emojiFor(r.name)} label={r.name} small tone="amber" onClick={() => mark("absent", r.name)} />} />
    </Step>
  );
  if (op) {
    const away = !["present", "late", "moved"].includes(op.status);
    const notOnALine = loose.some((x) => x.id === op.id);
    return (
      <Step title={op.name} emoji="🧑‍🏭" onBack={() => setOp(null)}>
        <TileGrid cols={2}>{notOnALine && <Tile emoji="➕" label={"Put on " + lineName} sub="Not on a line yet" tone="green" onClick={() => put(op)} />}{away ? <Tile emoji="👍" label="Here after all" tone="green" onClick={() => mark("present", "")} /> : <Tile emoji="✋" label="Absent today" tone="red" onClick={() => setAsking(true)} />}<Tile emoji="⬅️" label="Leave it as it is" tone="gray" onClick={() => setOp(null)} /></TileGrid>
      </Step>
    );
  }
  return (
    <Step title={here + " here of " + mine.length + " on this line"} emoji="🧑‍🏭" onBack={onBack} right={loose.length ? <span className="text-lg font-semibold text-amber-700">{loose.length} in today, not on a line yet</span> : undefined}>
      {mine.length + loose.length === 0 && onStart ? <TileGrid cols={1}><Tile emoji="🌅" label="Start your lines" sub="Nobody is placed yet. Do the roll call and share the people out" tone="green" onClick={onStart} /></TileGrid> : <PagedTiles items={[...mine, ...loose]} perPage={12} cols={4} empty="Nobody is in today. Mark who is in with Start your lines." render={(o: any) => <Tile key={o.id} emoji="👤" label={o.name} sub={loose.some((x) => x.id === o.id) ? "Not on a line yet" : o.status === "present" ? undefined : (o.reason ? o.status + " · " + o.reason : o.status)} small tone={loose.some((x) => x.id === o.id) ? "amber" : ["present", "moved"].includes(o.status) ? "green" : o.status === "late" ? "amber" : "gray"} onClick={() => setOp(o)} />} />}
    </Step>
  );
}

// ---------------------------------------------------------------------------------------------------------------- machine check
// The start-of-shift check of the machines on this line, one question at a time. Anything not OK tells the mechanic.
function MachineCheck({ lineId, date, who, onBack, finish }: { lineId: string; date: string; who: string; onBack: () => void; finish: (t: string, e?: boolean) => void }) {
  const [data, setData] = useState<any>(null); const [res, setRes] = useState<{ typeId: string; itemId: string; ok: boolean }[]>([]);
  useEffect(() => { maintenanceApi<any>("/checks?lineId=" + encodeURIComponent(lineId) + "&date=" + date).then(setData).catch((e) => finish(e.message, true)); }, []);
  if (!data) return <div className="flex h-full items-center justify-center text-3xl text-gray-500">Loading…</div>;
  const todo: any[] = data.types.flatMap((t: any) => t.items.filter((i: any) => i.ok === null).map((i: any) => ({ typeId: t.machineTypeId, typeName: t.machineTypeName, id: i.id, text: i.text })));
  if (!todo.length) return <Step title="Machine check" emoji="📋" onBack={onBack}><div className="flex h-full items-center justify-center text-center text-3xl font-semibold text-gray-600"><Pic e="✅" className="mr-3 h-12 w-12" />{data.types.length ? "Today's check is done." : "No machines to check on this line."}</div></Step>;
  const cur = todo[res.length];
  const answer = async (ok: boolean) => {
    const next = [...res, { typeId: cur.typeId, itemId: cur.id, ok }];
    if (next.length < todo.length) { setRes(next); return; }
    if (!who) { finish(needName, true); return; }
    try { const r = await maintenanceApi<any>("/checks", send("POST", { lineId, date, by: who, results: next })); finish("Check saved." + (r && r.failed ? " " + r.failed + " not OK: the mechanic is told." : "")); } catch (e: any) { finish(e.message, true); }
  };
  return (
    <Step title={cur.typeName + " · " + (res.length + 1) + " of " + todo.length} emoji="📋" onBack={() => (res.length ? setRes(res.slice(0, -1)) : onBack())}>
      <div className="flex h-full min-h-0 flex-col gap-3">
        <div className="flex min-h-0 flex-1 items-center justify-center rounded-3xl border-4 border-gray-300 bg-white p-4 text-center text-4xl font-semibold" data-testid="check-item">{cur.text}</div>
        <div className="h-40 shrink-0"><TileGrid cols={2}><Tile emoji="👍" label="OK" tone="green" onClick={() => answer(true)} /><Tile emoji="👎" label="Not OK" tone="red" onClick={() => answer(false)} /></TileGrid></div>
      </div>
    </Step>
  );
}

void queueingFetch;
