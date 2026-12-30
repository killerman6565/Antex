import { useEffect, useRef, useState } from "react";
import { rateFromStopwatch } from "@workspace/production-calc/antex";
import { send, fmtDay, fmtM, usePoll, fmtNum } from "../shared";
import { tabletApi as axApi } from "./offline"; // writes wait in the offline queue when there is no signal
import BreakdownView, { BreakdownPanel } from "../care/BreakdownView";
import type { Lookups } from "../types";
import { Measure, TabletChecks, type MeasureSpec } from "../quality/TabletChecks";
import { limitText } from "../quality/api";
import { RunLabelButton } from "../RunLabelButton";
import { AlertTriangle, ClipboardList, Flag, Hand, Layers, LayoutGrid, ListChecks, MoreHorizontal, PackageMinus, PackageX, Pause, Play, Repeat, Ruler, Scale, Sparkles, Square, Trash2, Wrench, type LucideIcon } from "lucide-react";
import CallButton from "../care/CallButton";
import { useConfirm } from "@/components/confirm";
import { ActionTile, Banner, Big, NumField, NumPad, NumShow, Panel, TONE, ViewHead, mmss, tileTone, useAct, useTab, type Tile, type TileJob, type Changeover } from "./ui";

// One machine: the job card on the left, one big button for each thing the operator does. Each action is a screen of its own so there is one task at a time.
type View = "main" | "heads" | "start" | "setup" | "output" | "stop" | "reject" | "waste" | "checks" | "finish" | "packed" | "breakdown";
const WASTE_FALLBACK = ["Beam row", "Weft", "Warping", "Bobbins", "Spandex tail", "Yarn ends"];
const input = "min-h-[60px] w-full rounded-xl border-2 border-gray-400 px-3 text-2xl";

export default function MachineScreen({ code, lookups, onHome }: { code: string; lookups: Lookups | null; onHome: () => void }) {
  const { t, op } = useTab();
  const { data: tile, err, reload } = usePoll<Tile>(() => axApi("/floor/machines/" + encodeURIComponent(code)), 8000, [code]);
  const [view, setView] = useState<View>("main"); const [now, setNow] = useState(Date.now());
  // "Saved" stays on screen for a moment after the screen goes back, long enough to be seen
  const [flash, setFlash] = useState(""); const flashTimer = useRef<number | undefined>(undefined);
  const saved = (msg?: string) => { setFlash(msg || t("Saved")); window.clearTimeout(flashTimer.current); flashTimer.current = window.setTimeout(() => setFlash(""), 3000); };
  useEffect(() => () => window.clearTimeout(flashTimer.current), []);
  useEffect(() => { const i = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(i); }, []);
  useEffect(() => setView("main"), [code]);
  if (!tile) return <div className="p-6 text-2xl">{err ? <Banner err={err} /> : t("Loading...")}</div>;
  const toast = flash && <div role="status" className="fixed inset-x-3 top-20 z-30 mx-auto max-w-xl rounded-2xl border-4 border-green-700 bg-green-50 p-4 text-center text-3xl font-bold text-green-900 shadow-lg">✔ {flash}</div>;

  const job: TileJob | undefined = tile.running.find((j) => j.status === "running") || tile.running[0];
  const setupJob = job || tile.next[0];
  const back = () => { setView("main"); reload(); };
  const finished = (msg?: string) => { saved(msg); back(); };
  const props = { tile, job, setupJob, lookups, done: finished, back: () => setView("main"), reload };
  const tone = tileTone(tile, now); const col = TONE[tone.tone];
  const machineStop = tile.stops.find((s) => s.scope === "machine");

  const screen = () => {
    if (view === "start") return <Wrap><ViewHead title={t("Start the job")} onBack={props.back} /><StartView {...props} /></Wrap>;
    if (view === "setup") return <Wrap><ViewHead title={t("Set-up sheet") + ", " + tile.code} onBack={props.back} /><SetupView {...props} /></Wrap>;
    if (view === "output") return <Wrap><ViewHead title={t("Book metres") + ", " + tile.code} onBack={props.back} /><OutputView {...props} /></Wrap>;
    if (view === "heads") return <Wrap><ViewHead title={t("Heads")} onBack={props.back} /><StopView {...props} startHeads onBroken={() => setView("breakdown")} /></Wrap>;
    if (view === "stop") return <Wrap><ViewHead title={t("Why did it stop?")} onBack={props.back} /><StopView {...props} onBroken={() => setView("breakdown")} /></Wrap>;
    if (view === "reject") return <Wrap><ViewHead title={t("Reject or rework")} onBack={props.back} /><RejectView {...props} /></Wrap>;
    if (view === "waste") return <Wrap><ViewHead title={t("Waste")} onBack={props.back} /><WasteView {...props} /></Wrap>;
    if (view === "checks") return <Wrap><ViewHead title={t("Checks")} onBack={props.back} /><ChecksView {...props} /></Wrap>;
    if (view === "breakdown") return <Wrap><ViewHead title={t("Breakdown")} onBack={props.back} /><BreakdownView tile={tile} done={() => finished(t("Saved. The workshop has been called."))} /></Wrap>;
    if (view === "finish") return <Wrap><ViewHead title={t("Finish the job")} onBack={props.back} /><FinishView {...props} done={() => { setView("packed"); reload(); }} /></Wrap>;
    if (view === "packed") return (
      <Wrap><div className="mx-auto mt-10 max-w-xl rounded-3xl border-4 border-green-700 bg-green-50 p-8 text-center">
        <div aria-hidden className="text-8xl">✔ ▣</div><div className="mt-3 text-4xl font-bold">{t("Job finished")}</div><div className="mt-2 text-3xl">{t("Take it to Packing")}</div>
        <Big kind="primary" className="mt-6 w-full" onClick={onHome}>{t("Home")}</Big></div></Wrap>
    );
    const total = job?.heads || tile.heads || 1; const headStops = tile.stops.filter((s) => s.scope === "head").length; const runningHeads = machineStop || !job || job.status !== "running" ? 0 : Math.max(0, total - headStops);
    const pct = job && job.metres ? Math.min(100, Math.round((job.producedM / job.metres) * 100)) : 0;
    return (
      <Wrap>
        {err && <Banner err={err} />}
        <div className="mb-3 rounded-2xl border-2 border-gray-200 bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate text-3xl font-black">{tile.code} {(lookups?.departments.find((d) => d.key === tile.dept)?.name || tile.dept).toLowerCase()}</div>
              <div className="truncate text-base text-gray-600">{job ? job.productCode + ", " + t("job") + " " + job.no + " " : t("No job") + " "}{job && <span className="font-semibold" style={{ color: col.bg }}>{total > 1 ? runningHeads + " " + t("of") + " " + total + " " + t("heads running") : t(tone.word)}</span>}{!job && <span className="font-semibold" style={{ color: col.bg }}>{t(tone.word)}</span>}</div>
            </div>
            <div className="shrink-0 text-right"><div className="text-xs font-semibold tracking-wider text-gray-500">{t("METRES TODAY").toUpperCase()}</div><div className="text-5xl font-black tabular-nums">{fmtM(tile.metresToday || 0).replace(/ ?m$/, "")}</div></div>
          </div>
          {job && <div className="mt-3"><div className="h-3 overflow-hidden rounded bg-gray-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-green-600" style={{ width: pct + "%" }} /></div><div className="mt-1 flex justify-between text-sm text-gray-600"><span>{fmtM(job.producedM)} / {fmtM(job.metres)}</span><span>{t("Due")} {fmtDay(job.due)}</span></div></div>}
          {tile.rejects && (tile.rejects.capKg !== null || tile.rejects.targetPct !== null) && <div className="mt-2 text-base text-gray-600">{t("Rejects this week")}: <b className={tile.rejects.capKg !== null && tile.rejects.weekKg > tile.rejects.capKg ? "text-red-700" : "text-gray-900"}>{fmtNum(tile.rejects.weekKg, 1)}{tile.rejects.capKg !== null ? " / " + tile.rejects.capKg : ""} kg</b>{tile.rejects.targetPct !== null ? ". " + t("Reject target") + " " + fmtNum(tile.rejects.targetPct, Number.isInteger(tile.rejects.targetPct) ? 0 : 1) + "%" : ""}</div>}
        </div>
        {tile.changeover && <ChangeoverCard c={tile.changeover} lookups={lookups} reload={reload} />}
        {tile.breakdown && <div className="mb-3"><BreakdownPanel tile={tile} now={now} done={reload} /></div>}
        {machineStop && !tile.breakdown && <div className="mb-3"><StopClock stop={machineStop} now={now} label={t("Machine is running again")} reload={() => finished(t("Running again"))} />
          <Big className="mt-2 w-full" icon="⚠" onClick={() => setView("breakdown")}>{t("It is broken: call the workshop")}</Big></div>}
        {tile.stops.filter((s) => s.scope === "head").map((s) => <div key={s.id} className="mb-3"><StopClock stop={s} now={now} label={t("Head {} running again", s.lane ?? 1)} reload={() => finished(t("Running again"))} /></div>)}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <ActionTile tone="green" icon={Play} title={t("Start job")} sub={t("Next job from the plan")} onClick={() => setView("start")} disabled={!!machineStop} />
          <ActionTile tone="amber" icon={Pause} title={t("Stopped")} sub={t("Pick the reason")} onClick={() => setView("stop")} disabled={!!machineStop || !!tile.breakdown} />
          <ActionTile tone="blue" icon={Ruler} title={t("Book metres")} sub={total > 1 ? t("Per head") : t("How many metres")} onClick={() => setView("output")} disabled={!job} />
          <ActionTile icon={ClipboardList} title={t("Set-up sheet")} sub={setupJob && !setupJob.setupAt ? t("Open and sign off") : t("Signed off")} onClick={() => setView("setup")} disabled={!setupJob} />
          {total > 1 && <ActionTile icon={Layers} title={t("Heads")} sub={runningHeads + " " + t("of") + " " + total + " " + t("running")} onClick={() => setView("heads")} disabled={!tile.running.length} />}
          <ActionTile icon={Scale} title={t("Rejects")} sub={t("Weigh and record kg")} onClick={() => setView("reject")} />
          <ActionTile icon={Trash2} title={t("Waste")} sub={t("Yarn and spandex kg")} onClick={() => setView("waste")} />
          <ActionTile icon={ListChecks} title={t("Checks")} sub={t("Checks due now")} onClick={() => setView("checks")} />
          <ActionTile icon={Flag} title={t("Finish job")} sub={t("Close it and go to packing")} onClick={() => setView("finish")} disabled={!job} />
          <CallButton machine={tile.code} tile />
          <ActionTile icon={LayoutGrid} title={t("Machine board")} sub={t("Department view")} onClick={() => { window.location.href = "/tv/" + tile.dept; }} />
        </div>
      </Wrap>
    );
  };
  return <>{toast}{screen()}</>;
}
const Wrap = ({ children }: { children: React.ReactNode }) => <div className="mx-auto max-w-[1100px] p-3 pb-28">{children}</div>;

type VP = { tile: Tile; job?: TileJob; setupJob?: TileJob; lookups: Lookups | null; done: (msg?: string) => void; back: () => void; reload: () => void };

function JobCard({ job, next }: { job?: TileJob; next?: TileJob }) {
  const { t } = useTab();
  if (!job) return <Panel><div className="text-2xl font-bold text-gray-500">{t("No job")}</div>{next && <div className="mt-2 text-xl">{t("Next job")}: <b>{next.no}</b> {next.productCode} · {next.customer}</div>}</Panel>;
  const pct = job.metres ? Math.min(100, Math.round((job.producedM / job.metres) * 100)) : 0; const left = Math.max(0, job.metres - job.producedM);
  return (
    <Panel>
      <div className="text-lg text-gray-500">{job.no}</div><div className="text-2xl font-bold leading-tight">{job.productName || job.productCode}</div><div className="text-xl">{job.customer}</div>
      <div className="my-3 h-8 overflow-hidden rounded-lg bg-gray-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-green-600" style={{ width: pct + "%" }} /></div>
      <div className="grid grid-cols-3 gap-2 text-center"><Fig l={t("Target")} v={fmtM(job.metres)} /><Fig l={t("Made")} v={fmtM(job.producedM)} /><Fig l={t("Left")} v={fmtM(left)} /></div>
      {job.stopAt ? <div className="mt-2 rounded-lg bg-amber-50 p-2 text-xl font-semibold">{t("Stop at")} {fmtM(job.stopAt)} ({t("whole order line")})</div> : null}
      <div className="mt-2 flex flex-wrap justify-between gap-x-4 text-xl"><span>{t("Due")}: <b>{fmtDay(job.due)}</b></span><span>{t("Heads")}: <b>{job.heads}</b></span></div>
    </Panel>
  );
}
const Fig = ({ l, v }: { l: string; v: string }) => <div className="rounded-lg bg-gray-100 p-2"><div className="text-base text-gray-600">{l}</div><div className="text-2xl font-bold tabular-nums">{v}</div></div>;

/** The running stop clock with the button the operator presses when the machine runs again. */
function StopClock({ stop, now, label, reload }: { stop: Tile["stops"][number]; now: number; label: string; reload: () => void }) {
  const { op } = useTab(); const a = useAct();
  return (
    <div className="rounded-2xl border-4 border-amber-500 bg-amber-50 p-3">
      <div className="text-2xl font-bold">▲ {useTab().t(stop.reason)}</div>
      {/* the clock compares the tablet's time with the server's start time; fine unless the tablet clock is wrong */}
      <div className="my-1 text-6xl font-bold tabular-nums" aria-live="off">{mmss(now - new Date(stop.startedAt).getTime())}</div>
      <Banner err={a.err} />
      <Big kind="primary" icon="▶" className="w-full" disabled={a.busy} onClick={() => a.run(async () => { await axApi("/floor/stops/" + stop.id + "/resume", send("POST", { operator: op.label })); reload(); })}>{label}</Big>
    </div>
  );
}

// ---------------------------------------------------------------- start
function StartView({ tile, done }: VP) {
  const { t, op } = useTab(); const a = useAct();
  const stopped = tile.stops.some((s) => s.scope === "machine");
  const list = [...tile.running.filter((j) => j.status !== "running"), ...tile.next];
  return (
    <div>
      <Banner err={a.err} />
      {stopped && <div className="mb-3 rounded-xl bg-amber-100 p-3 text-xl">{t("Machine is stopped. Press 'Machine is running again' first.")}</div>}
      {!list.length && <div className="p-4 text-2xl text-gray-600">{t("No job is waiting for this machine")}</div>}
      <div className="space-y-3">{list.map((j, i) => (
        <Big key={j.id} kind={i === 0 ? "primary" : "plain"} className="w-full !justify-start !text-left" disabled={a.busy || stopped} onClick={() => a.run(async () => { const r = await axApi("/floor/jobs/" + j.id + "/start", send("POST", { operator: op.label, machine: tile.code, heads: j.heads, lane: j.lane })); done(r?.queued ? t("Kept on this tablet. It sends when the signal is back.") : t("Job started")); })}>
          <span className="flex items-center gap-3"><span className="text-3xl">{i + 1}</span><span><span className="block">{j.no} · {j.productCode}</span><span className="block text-lg font-normal">{j.customer} · {fmtM(j.metres)} · {fmtDay(j.due)}</span></span></span></Big>
      ))}</div>
    </div>
  );
}

// ---------------------------------------------------------------- set-up
function useCard(jobId?: number) {
  const [card, setCard] = useState<any>(null); const [err, setErr] = useState("");
  useEffect(() => { setCard(null); if (jobId) axApi("/plan/jobs/" + jobId + "/card").then(setCard).catch((e) => setErr(e.message || "No connection.")); }, [jobId]);
  return { card, err };
}
// What the setter fills in on the machine. The speed and the piece weight come from the stopwatch and the sample, so they are not typed here.
const SKIP_RESULT = ["setBy", "startAt", "finishAt", "runSpeed", "pieceWeight"];
function SetupView({ tile, setupJob, lookups, back }: VP) {
  const { t, op } = useTab(); const a = useAct(); const { card, err } = useCard(setupJob?.id);
  const starts = tile.changeover?.going && !tile.changeover.setupAt && tile.changeover.toJob === setupJob?.id;
  useEffect(() => { if (starts && setupJob) axApi("/floor/jobs/" + setupJob.id + "/setup-start", send("POST", { operator: op.label })).catch(() => { /* the clock still closes when the set-up is signed */ }); }, [starts]); // eslint-disable-line react-hooks/exhaustive-deps
  const [vals, setVals] = useState<Record<string, string>>({}); const [sg, setSg] = useState(""), [sm, setSm] = useState("1"), [swM, setSwM] = useState("10");
  const [t0, setT0] = useState<number | null>(null); const [sec, setSec] = useState<number | null>(null); const [tick, setTick] = useState(0); const [result, setResult] = useState<number | null>(null);
  const loaded = useRef(false);
  useEffect(() => { if (card && !loaded.current) { loaded.current = true; setVals(Object.fromEntries(Object.entries(card.setup.values || {}).map(([k, v]) => [k, String(v)]))); } }, [card]);
  useEffect(() => { if (t0 === null) return; const i = window.setInterval(() => setTick(Date.now()), 100); return () => window.clearInterval(i); }, [t0]);
  const signed = result !== null || !!setupJob?.setupAt;
  if (!setupJob) return null;
  const fields: { key: string; label: string; type: string; unit?: string }[] = card ? [...card.setup.fields, ...card.setup.resultFields.filter((f: any) => !SKIP_RESULT.includes(f.key))] : [];
  const speedWord = (setupJob.heads || 1) > 1 ? t("Speed per head") : t("Speed"); const elapsed = t0 !== null ? (tick - t0) / 1000 : sec; const perHead = sec && Number(swM) > 0 ? Math.round(rateFromStopwatch(sec, Number(swM)) * 100) / 100 : null;
  const save = () => a.run(async () => {
    const values = Object.fromEntries(Object.entries({ ...vals, setBy: op.label }).filter(([, v]) => String(v).trim()));
    const r = await axApi<{ ratePerHead: number | null }>("/floor/jobs/" + setupJob.id + "/setup", send("POST", { operator: op.label, values, sampleG: Number(sg) > 0 && Number(sm) > 0 ? Number(sg) : undefined, sampleM: Number(sg) > 0 && Number(sm) > 0 ? Number(sm) : undefined, stopwatchSec: sec || undefined, stopwatchM: sec ? Number(swM) || 10 : undefined }));
    setResult((r as { queued?: boolean }).queued ? -2 : r.ratePerHead ?? -1); window.scrollTo(0, 0);
  });
  return (
    <div className="space-y-4">
      <div className="text-xl text-gray-600">{setupJob.no} · {setupJob.productCode}</div>
      <Banner err={a.err || err} />
      {result !== null && <div role="status" className="rounded-xl border-4 border-green-700 bg-green-50 p-3 text-2xl font-bold">✔ {result === -2 ? t("Set-up kept on this tablet. It sends when the signal is back.") : <>{(setupJob.heads || 1) > 1 ? t("Set-up saved. Speed per head:") : t("Set-up saved. Speed:")} {result > 0 ? result + " " + t("m per minute") : "-"}</>}</div>}
      {signed && result !== -2 && <RunLabelButton jobId={setupJob.id} size={lookups?.settings.labelSize} big />}
      <Panel>
        <div className="mb-2 text-2xl font-bold">{speedWord}</div>
        <div className="mb-3 text-xl">{t("Press start at the first metre and stop at 10 m")}</div>
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
          <div className="text-center text-7xl font-bold tabular-nums" aria-live="off">{elapsed === null ? "0.0" : elapsed.toFixed(1)} <span className="text-3xl">s</span></div>
          <div className="flex gap-2">{t0 === null ? <Big kind="primary" icon="▶" onClick={() => { setSec(null); setT0(Date.now()); setTick(Date.now()); }}>{t("Start")}</Big> : <Big kind="danger" icon="■" onClick={() => { setSec(Math.round(((Date.now() - t0) / 1000) * 10) / 10); setT0(null); }}>{t("Stop")}</Big>}
            <Big onClick={() => { setT0(null); setSec(null); }}>{t("Reset")}</Big></div>
        </div>
        <div className="mt-3 grid items-center gap-3 sm:grid-cols-2"><div className="text-xl font-semibold">{t("Metres run")}<NumField label={t("Metres run")} value={swM} onChange={setSwM} unit="m" /></div>
          <div className="rounded-xl bg-gray-100 p-3 text-center"><div className="text-lg">{speedWord}</div><div className="text-4xl font-bold tabular-nums">{perHead ?? "-"} <span className="text-xl">{t("m per minute")}</span></div>
            {perHead && setupJob.heads > 1 && <div className="text-lg">{t("All heads")}: {Math.round(perHead * setupJob.heads * 100) / 100}</div>}</div></div>
      </Panel>
      <Panel><div className="grid gap-3 sm:grid-cols-2">
        <div className="text-xl font-semibold">{t("Sample weight (g)")}<NumField label={t("Sample weight (g)")} value={sg} onChange={setSg} unit="g" /></div>
        <div className="text-xl font-semibold">{t("Sample length (m)")}<NumField label={t("Sample length (m)")} value={sm} onChange={setSm} unit="m" /></div></div></Panel>
      <Panel><div className="divide-y divide-gray-100">{!card && !err && <div className="text-xl">{t("Loading...")}</div>}
        {fields.map((f) => f.type === "number" ? <div key={f.key} className="flex items-center justify-between gap-3 py-2 text-lg"><span className="text-gray-800">{t(f.label)}{f.unit ? " (" + f.unit + ")" : ""}</span><NumField inline className="w-1/2" label={t(f.label)} value={vals[f.key] || ""} onChange={(x) => setVals({ ...vals, [f.key]: x })} unit={f.unit} /></div>
          : <label key={f.key} className="flex items-center justify-between gap-3 py-2 text-lg"><span className="text-gray-800">{t(f.label)}{f.unit ? " (" + f.unit + ")" : ""}</span><input className="min-h-[56px] w-1/2 rounded-lg border-b-2 border-gray-300 bg-transparent px-2 text-right text-xl font-bold focus:border-green-700 focus:outline-none" inputMode="text" value={vals[f.key] || ""} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} /></label>)}</div></Panel>
      <div className="grid grid-cols-2 gap-3"><Big onClick={back}>{t("Back")}</Big><Big kind="primary" icon="✔" disabled={a.busy} onClick={save}>{a.busy ? t("Saving...") : t("Sign off")}</Big></div>
    </div>
  );
}

// ---------------------------------------------------------------- output
/** Books metres. When the server says the amount looks impossible it asks, and the operator says whether it is right. */
function useBooking() {
  const { ask, dialog } = useConfirm();
  const book = async <T,>(path: string, body: Record<string, unknown>): Promise<T> => {
    try { return await axApi<T>(path, send("POST", body)); }
    catch (e: any) { if (e.body?.needsConfirm && await ask({ title: "Check the number", body: e.message, confirm: "Yes, it is right", cancel: "Go back" })) return await axApi<T>(path, send("POST", { ...body, confirm: true })); throw e; }
  };
  return { book, dialog };
}
function OutputView({ job, tile, done }: VP) {
  const { book, dialog } = useBooking(); const tapes = Math.max(1, job?.tapesAcross || 1);
  const { t, op } = useTab(); const a = useAct(); const [v, setV] = useState(""); const [total, setTotal] = useState(false); const [typed, setTyped] = useState(false);
  const [per, setPer] = useState<number[]>([]); const [out, setOut] = useState<number[]>([]); const [res, setRes] = useState<{ producedM: number; warn: string } | null>(null);
  if (!job) return null;
  const nHeads = job.heads || 1; const headStopped = tile.stops.filter((x) => x.scope === "head").map((x) => x.lane); const hour = new Date(); const hh = (d: Date) => String(d.getHours()).padStart(2, "0") + ":00";
  const sum = per.reduce((x, y, i) => x + (out.includes(i + 1) ? 0 : y || 0), 0);
  if (nHeads > 1 && !typed) return (
    <div>{dialog}
      <div className="mb-3 text-lg font-semibold">{job.productCode}, {t("order")} {job.no}, {hh(new Date(hour.getTime() - 3600e3))} {t("to")} {hh(hour)}</div>
      <Banner err={a.err} />
      <div className="space-y-3">{Array.from({ length: nHeads }, (_, i) => i + 1).map((n) => { const off = out.includes(n) || headStopped.includes(n); return (
        <div key={n} className="flex items-center gap-3 rounded-2xl border-2 border-gray-200 bg-white p-3"><div className="w-24 text-xl font-bold">{t("Head")} {n}</div>
          <button type="button" aria-label="minus" disabled={off} onClick={() => setPer((p) => { const c = [...p]; c[n - 1] = Math.max(0, (c[n - 1] || 0) - 5); return c; })} className="h-14 w-14 rounded-xl border-2 border-sky-700 text-3xl font-bold text-sky-800 disabled:opacity-30">-</button>
          <div className="flex-1 text-center text-4xl font-black tabular-nums">{off ? 0 : per[n - 1] || 0} <span className="text-lg font-normal text-gray-500">m</span></div>
          <button type="button" aria-label="plus" disabled={off} onClick={() => setPer((p) => { const c = [...p]; c[n - 1] = (c[n - 1] || 0) + 5; return c; })} className="h-14 w-14 rounded-xl border-2 border-sky-700 text-3xl font-bold text-sky-800 disabled:opacity-30">+</button>
          <button type="button" aria-pressed={off} disabled={headStopped.includes(n)} onClick={() => setOut((o) => (o.includes(n) ? o.filter((x) => x !== n) : [...o, n]))} className={"min-h-[56px] w-28 rounded-lg px-2 text-base font-semibold " + (off ? "bg-gray-200 text-gray-700" : "bg-green-100 text-green-900")}>{off ? t("Out of work") : t("Running")}</button></div>); })}</div>
      {res && <div role="status" className="mt-3 rounded-xl border-4 border-green-700 bg-green-50 p-3 text-2xl font-bold">✔ {t("Saved")}: {fmtM(res.producedM)}</div>}
      <Big kind="primary" icon="✔" className="mt-3 w-full" disabled={a.busy || !(sum > 0)} onClick={() => a.run(async () => {
        const r0 = await book<{ producedM: number; warn: string; queued?: boolean }>("/floor/jobs/" + job.id + "/output", { operator: op.label, machineMetres: true, heads: Array.from({ length: nHeads }, (_, i) => ({ lane: (job.lane || 1) + i, metres: out.includes(i + 1) || headStopped.includes(i + 1) ? 0 : per[i] || 0 })) }); const rr = r0.queued ? { producedM: job.producedM + sum * tapes, warn: "" } : r0; setRes(rr); setPer([]); if (!rr.warn) done(t("Saved") + " · " + t("Total on the job") + ": " + fmtM(rr.producedM));
      })}>{a.busy ? t("Saving...") : t("Save hour")} {sum > 0 ? "(" + sum + " m)" : ""}</Big>
      <Big className="mt-3 w-full" onClick={() => setTyped(true)}>{t("Type a total or counter reading")}</Big>
    </div>
  );
  return (
    <div className="grid gap-4 md:grid-cols-2">{dialog}
      <div>
        <div className="mb-2 text-xl text-gray-600">{job.no} · {fmtM(job.producedM)} / {fmtM(job.metres)}</div>
        <div className="mb-3 grid grid-cols-2 gap-2"><Big kind={!total ? "blue" : "plain"} onClick={() => setTotal(false)}>{t("Add metres")}</Big><Big kind={total ? "blue" : "plain"} onClick={() => setTotal(true)}>{t("Counter reading")}</Big></div>
        <Banner err={a.err} />
        {res && <div role="status" className={"mb-3 rounded-xl border-4 p-3 text-2xl font-bold " + (res.warn ? "border-amber-500 bg-amber-50" : "border-green-700 bg-green-50")}>{res.warn ? "▲ " + res.warn : "✔ " + t("Saved")}<div className="text-xl">{t("Total on the job")}: {fmtM(res.producedM)}</div></div>}
      </div>
      <div>{tapes > 1 && <div className="mb-2 rounded-xl bg-amber-50 p-3 text-xl font-semibold">{t("Metres of machine")}{v ? <> = {fmtM(Number(v) * tapes)} {t("of tape")} ({tapes} {t("tapes")})</> : null}</div>}<NumShow value={v} unit="m" /><NumPad value={v} onChange={setV} />
        <Big kind="primary" icon="✔" className="mt-3 w-full" disabled={a.busy || !v} onClick={() => a.run(async () => {
          const r0 = await book<{ producedM: number; warn: string; queued?: boolean }>("/floor/jobs/" + job.id + "/output", { operator: op.label, machineMetres: true, [total ? "total" : "metres"]: Number(v) }); const r = r0.queued ? { producedM: total ? Number(v) * tapes : job.producedM + Number(v) * tapes, warn: "" } : r0; setRes(r); setV(""); if (!r.warn) done(t("Saved") + " · " + t("Total on the job") + ": " + fmtM(r.producedM));
        })}>{a.busy ? t("Saving...") : t("Save")}</Big></div>
    </div>
  );
}

// ---------------------------------------------------------------- stop
// The changeover clock: waiting for somebody to start, then setting up. Half as long again as the target and it asks why.
function ChangeoverCard({ c, lookups, reload }: { c: Changeover; lookups: Lookups | null; reload: () => void }) {
  const { t, op } = useTab(); const a = useAct();
  const reasons = (lookups?.reasons || []).filter((r) => r.kind === "changeover");
  const ask = c.late && !c.reason;
  const say = !c.going ? t("Changeover took {} min", c.minutes) : c.restart ? t("Restarting {}: {} min", c.toNo, c.minutes) : t("Changeover to {}: {} min", c.toNo, c.minutes);
  return (
    <div className={"mb-3 rounded-2xl border-4 p-3 " + (c.late ? "border-red-600 bg-red-50" : "border-amber-500 bg-amber-50")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-2xl font-black">{say}</div>
          <div className="text-lg">{c.target ? t("Target {} min", c.target) + " (est.)" : ""}{c.going && c.setupAt ? " · " + t("Setting up") : c.going ? " · " + t("Waiting") : ""}</div>
        </div>
        {c.going && !c.setupAt && <Big kind="amber" icon="▶" disabled={a.busy} onClick={() => a.run(async () => { await axApi("/floor/jobs/" + c.toJob + "/setup-start", send("POST", { operator: op.label })); reload(); })}>{t("Start set-up")}</Big>}
      </div>
      <Banner err={a.err} />
      {ask && <div className="mt-2"><div className="mb-2 text-xl font-bold">{t("Why is it taking long?")}</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">{reasons.map((r) => <Big key={r.id} disabled={a.busy} className="!text-lg" onClick={() => a.run(async () => { await axApi("/floor/changeovers/" + c.id + "/reason", send("POST", { reasonId: r.id })); reload(); })}>{t(r.name)}</Big>)}</div></div>}
    </div>
  );
}

const isBreakdown = (reason: string) => /break\s*down/i.test(reason);
const STOP_ICON: [RegExp, LucideIcon][] = [[/break/i, Wrench], [/beam|run out/i, PackageX], [/short/i, PackageMinus], [/change/i, Repeat], [/clean/i, Sparkles], [/manage/i, Hand], [/other/i, MoreHorizontal]];
function StopView({ tile, lookups, done, startHeads, onBroken }: VP & { startHeads?: boolean; onBroken: () => void }) {
  const { t, op } = useTab(); const a = useAct(); const [heads, setHeads] = useState(!!startHeads); const [sel, setSel] = useState<number[]>([]);
  const all = (lookups?.reasons || []).filter((r) => r.kind === "stop" && (!r.dept || r.dept === tile.dept));
  // an idle machine can still break; nothing else is lost time on it
  const usable = tile.running.length ? all : all.filter((r) => isBreakdown(r.name));
  // what was used last on this machine comes first
  const last = tile.lastReasons || []; const rank = (n: string) => { const i = last.indexOf(n); return i < 0 ? last.length : i; };
  const reasons = [...usable].sort((x, y) => rank(x.name) - rank(y.name));
  const taken = tile.stops.filter((s) => s.scope === "head").map((s) => s.lane);
  const stop = (reasonId: number, name: string) => {
    // a broken machine goes to the breakdown screen, which records it, stops the machine and calls the workshop
    if (isBreakdown(name) && !heads) { onBroken(); return; }
    void a.run(async () => {
      if (!heads) { const r = await axApi("/floor/machines/" + tile.code + "/stop", send("POST", { operator: op.label, reasonId })); done(r?.queued ? t("Kept on this tablet. It sends when the signal is back.") : t("Saved")); return; }
      // the API records one stop for each head, so one request each; a head that saved is dropped from the selection so a retry does not repeat it
      for (const lane of [...sel]) { await axApi("/floor/machines/" + tile.code + "/stop", send("POST", { operator: op.label, reasonId, scope: "head", lane })); setSel((s) => s.filter((x) => x !== lane)); }
      if (isBreakdown(name)) await axApi("/calls", send("POST", { kind: "maintenance", machine: tile.code, operator: op.label, note: name }));
      done(isBreakdown(name) ? t("Saved. The workshop has been called.") : t("Saved"));
    });
  };
  return (
    <div>
      <Banner err={a.err} />
      {tile.heads > 1 && !!tile.running.length && <div className="mb-3 grid grid-cols-2 gap-2"><Big kind={!heads ? "blue" : "plain"} onClick={() => setHeads(false)}>{t("Whole machine")}</Big><Big kind={heads ? "blue" : "plain"} onClick={() => setHeads(true)}>{t("Some heads")}</Big></div>}
      {heads && <div className="mb-3"><div className="mb-1 text-xl font-semibold">{t("Which heads stopped?")} ({sel.length})</div>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">{Array.from({ length: tile.heads }, (_, i) => i + 1).map((n) => <Big key={n} kind={sel.includes(n) ? "amber" : "plain"} disabled={taken.includes(n)} onClick={() => setSel(sel.includes(n) ? sel.filter((x) => x !== n) : [...sel, n])} className="!text-3xl">{sel.includes(n) ? "✔ " : ""}{n}</Big>)}</div></div>}
      <div className="mb-2 text-xl font-bold text-amber-800">{t("Why did {} stop?", tile.code)}</div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{reasons.map((r) => <ActionTile key={r.id} tone={isBreakdown(r.name) ? "red" : "plain"} icon={(STOP_ICON.find(([re]) => re.test(r.name)) || [0, Square])[1] as LucideIcon} title={t(r.name)} sub={isBreakdown(r.name) ? t("Calls the workshop") : last.includes(r.name) ? t("Used here lately") : undefined} disabled={a.busy || (heads && !sel.length)} onClick={() => stop(r.id, r.name)} />)}</div>
      {!usable.length && <div className="p-4 text-xl">{t("Loading...")}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- reject and waste
function RejectView({ tile, job, lookups, done }: VP) {
  const { t, op } = useTab(); const a = useAct(); const { card } = useCard(job?.id);
  const [reason, setReason] = useState(""); const [rework, setRework] = useState(false); const [unit, setUnit] = useState<"kg" | "m">("kg"); const [v, setV] = useState(""); const [note, setNote] = useState("");
  const gpm: number | null = card ? card.pieceWeightGpm : null; const reasons = (lookups?.reasons || []).filter((r) => r.kind === "reject" && (!r.dept || r.dept === tile.dept));
  const kg = unit === "kg" ? Number(v) : gpm ? (Number(v) * gpm) / 1000 : 0;
  return (
    <div className="grid gap-4 md:grid-cols-[1.3fr_1fr]">
      <div>
        <Banner err={a.err} />
        <div className="mb-3 grid grid-cols-2 gap-2"><Big kind={!rework ? "danger" : "plain"} onClick={() => setRework(false)}>{t("Reject")}</Big><Big kind={rework ? "amber" : "plain"} onClick={() => setRework(true)}>{t("Rework")}</Big></div>
        <div className="mb-1 text-xl font-semibold">{t("Reason")}</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{reasons.map((r) => <Big key={r.id} kind={reason === r.name ? "blue" : "plain"} onClick={() => setReason(r.name)} className="min-h-[72px] !text-lg">{reason === r.name ? "✔ " : ""}{t(r.name)}</Big>)}</div>
        <label className="mt-3 block text-xl font-semibold">{t("Note")}<input className={input} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <div>
        <div className="mb-2 grid grid-cols-2 gap-2"><Big kind={unit === "kg" ? "blue" : "plain"} onClick={() => setUnit("kg")}>{t("Weight (kg)")}</Big><Big kind={unit === "m" ? "blue" : "plain"} disabled={!gpm} onClick={() => setUnit("m")}>{t("Length (m)")}</Big></div>
        {!gpm && card && <div className="mb-2 text-base text-gray-700">{t("No weight per metre is set, so use kilograms.")}</div>}
        <NumShow value={v} unit={unit} /><NumPad value={v} onChange={setV} />
        <Big kind="primary" icon="✔" className="mt-3 w-full" disabled={a.busy || !reason || !(kg > 0)} onClick={() => a.run(async () => { await axApi("/floor/rejects", send("POST", { operator: op.label, jobId: job?.id, machine: tile.code, dept: tile.dept, kg: Math.round(kg * 1000) / 1000, reason, rework, note })); done(); })}>{a.busy ? t("Saving...") : t("Save")}</Big>
      </div>
    </div>
  );
}

function WasteView({ tile, job, lookups, done }: VP) {
  const { t, op } = useTab(); const a = useAct(); const [cat, setCat] = useState(""); const [v, setV] = useState("");
  const cats = (lookups?.reasons || []).filter((r) => r.kind === "waste" && (!r.dept || r.dept === tile.dept)).map((r) => r.name); const list = cats.length ? cats : WASTE_FALLBACK;
  return (
    <div className="grid gap-4 md:grid-cols-[1.3fr_1fr]">
      <div><Banner err={a.err} /><div className="mb-1 text-xl font-semibold">{t("Type of waste")}</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{list.map((c) => <Big key={c} kind={cat === c ? "blue" : "plain"} onClick={() => setCat(c)} className="min-h-[72px]">{cat === c ? "✔ " : ""}{t(c)}</Big>)}</div></div>
      <div><NumShow value={v} unit="kg" /><NumPad value={v} onChange={setV} />
        <Big kind="primary" icon="✔" className="mt-3 w-full" disabled={a.busy || !cat || !(Number(v) > 0)} onClick={() => a.run(async () => { await axApi("/floor/waste", send("POST", { operator: op.label, dept: tile.dept, machine: tile.code, jobId: job?.id, category: cat, kg: Number(v) })); done(); })}>{a.busy ? t("Saving...") : t("Save")}</Big></div>
    </div>
  );
}

// ---------------------------------------------------------------- checks
type Due = { code: string; text: string; slot: string; measure?: MeasureSpec };
function ChecksView({ tile, job }: VP) {
  const { t, op } = useTab(); const a = useAct(); const [due, setDue] = useState<Due[] | null>(null); const [bad, setBad] = useState(""); const [note, setNote] = useState(""); const [loadErr, setLoadErr] = useState(""); const [measure, setMeasure] = useState<Due | null>(null);
  const load = () => axApi<{ due: Due[] }>("/floor/checklists/due?dept=" + tile.dept + "&machine=" + encodeURIComponent(tile.code)).then((r) => setDue(r.due)).catch((e) => setLoadErr(e.message || "No connection."));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const post = (d: Due, ok: boolean) => a.run(async () => {
    await axApi("/floor/checklists/" + encodeURIComponent(d.code), send("POST", { operator: op.label, machine: tile.code, jobId: job?.id, slot: d.slot, values: ok ? { result: "ok" } : { result: "not ok", note } }));
    setBad(""); setNote(""); await load();
  });
  if (measure?.measure) return <Measure spec={measure.measure} machine={tile.code} checklist={measure.code} slot={measure.slot} onCancel={() => setMeasure(null)} onSaved={() => { setMeasure(null); void load(); }} />;
  return (
    <div className="space-y-3">
      <TabletChecks machine={tile.code} skip={(due || []).flatMap((d) => (d.measure ? [d.measure.id] : []))} />
      <Banner err={a.err || loadErr} />
      {!due && !loadErr && <div className="text-xl">{t("Loading...")}</div>}
      {due && !due.length && <Panel><div className="text-3xl font-bold">✔ {t("Nothing is due now")}</div></Panel>}
      {due?.map((d) => (
        <Panel key={d.code + d.slot}>
          <div className="text-2xl font-bold">{d.code}</div><div className="text-lg text-gray-600">{d.text} · {t("Due at {}", d.slot)}</div>
          {bad === d.code + d.slot ? (
            <div className="mt-3"><label className="block text-xl font-semibold">{t("What is wrong?")}<input className={input} autoFocus value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></label>
              <div className="mt-3 grid grid-cols-2 gap-3"><Big onClick={() => setBad("")}>{t("Cancel")}</Big><Big kind="danger" disabled={a.busy || !note.trim()} onClick={() => post(d, false)}>{t("Save")}</Big></div></div>
          ) : d.measure ? <div className="mt-3"><Big kind="blue" className="w-full" onClick={() => setMeasure(d)}>{t("Key in the number")} ({d.measure.name}, {limitText(d.measure)})</Big></div>
          : <div className="mt-3 grid grid-cols-2 gap-3"><Big kind="primary" icon="✔" disabled={a.busy} onClick={() => post(d, true)}>{t("OK")}</Big><Big kind="danger" icon="✕" disabled={a.busy} onClick={() => { setBad(d.code + d.slot); setNote(""); }}>{t("Not OK")}</Big></div>}
        </Panel>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- finish
function FinishView({ job, done, back }: VP) {
  const { book, dialog } = useBooking(); const tapes = Math.max(1, job?.tapesAcross || 1);
  const { t, op } = useTab(); const a = useAct(); const [v, setV] = useState(job ? String(Math.round((job.producedM / tapes) * 10) / 10) : "");
  const [lots, setLots] = useState<{ lotId: number; label: string; name: string; dyeLot: string; issuedKg: number }[]>([]); const [left, setLeft] = useState<Record<number, string>>({});
  useEffect(() => { if (job) axApi<{ lots: typeof lots }>("/floor/jobs/" + job.id + "/yarn").then((r) => setLots(r.lots)).catch(() => setLots([])); }, [job?.id]); // no signal: the yarn can still be returned at the store
  if (!job) return null;
  const returns = lots.map((l) => ({ lotId: l.lotId, kg: Number((left[l.lotId] || "").replace(",", ".")) })).filter((x) => x.kg > 0);
  return (
    <div className="grid gap-4 md:grid-cols-2">{dialog}
      <div className="min-w-0"><Panel><div className="text-lg text-gray-500">{job.no}</div><div className="text-2xl font-bold">{job.productName || job.productCode}</div><div className="text-xl">{job.customer}</div>
        <div className="mt-3 text-xl">{tapes > 1 ? t("Metres of machine in total") + " (" + tapes + " " + t("tapes") + ")" : t("Metres made in total")}</div></Panel>
        {lots.length > 0 && <Panel><div className="text-xl font-bold">{t("Yarn left over")}</div><div className="text-base text-gray-600">{t("Weigh what is left and give it back. Leave empty if nothing is left.")}</div>
          {lots.map((l) => (
            <div key={l.lotId} className="mt-3 flex items-center gap-3 text-lg">
              <span className="min-w-0 flex-1 break-all">{l.name}<span className="block text-sm text-gray-500">{l.label}{l.dyeLot ? ", " + l.dyeLot : ""}: {t("{} kg issued", fmtNum(l.issuedKg, 1))}</span></span>
              <NumField inline className="w-32" label={t("Yarn left over") + " " + l.name + " " + l.label} value={left[l.lotId] || ""} onChange={(x) => setLeft({ ...left, [l.lotId]: x })} unit="kg" />
              <span>kg</span>
            </div>
          ))}</Panel>}
        <Banner err={a.err} /></div>
      <div><NumShow value={v} unit="m" /><NumPad value={v} onChange={setV} />
        <div className="mt-3 grid grid-cols-2 gap-3"><Big onClick={back}>{t("Cancel")}</Big><Big kind="blue" icon="⚑" disabled={a.busy || v === ""} onClick={() => a.run(async () => { await book("/floor/jobs/" + job.id + "/finish", { operator: op.label, machineMetres: true, total: Number(v), returns }); done(); })}>{a.busy ? t("Saving...") : t("Finish")}</Big></div></div>
    </div>
  );
}
