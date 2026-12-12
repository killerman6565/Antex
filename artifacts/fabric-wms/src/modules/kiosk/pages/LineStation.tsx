import { RaiseCall } from "@/components/RaiseCall";
import { useEffect, useState } from "react";
import { api } from "@/modules/robot/lib/api";
import { queueingFetch } from "@/lib/offlineQueue";
import { cfgForDay, todayStr, type Config, type DayData } from "@/modules/robot/lib/calc";
import { useProductionDay } from "@/modules/robot/lib/useProductionDay";
import { hourReasonsOf, lostReasonsOf, needsReason } from "@/modules/robot/lib/losses";
import Stoppages from "@/modules/robot/components/Stoppages";
import { parseBundleScan } from "@/lib/bundlePrint";
import { maintenanceApi, qualityApi, send } from "@/lib/erpApi";

// A sewing line's tablet: the hour's units, the stoppage buttons, a machine that broke down, and bundle tickets scanned on and off the line. No menus.
const btn = "min-h-[52px] rounded-lg px-5 text-lg font-semibold active:opacity-80";
export default function LineStation({ station, who }: { station: any; who: string }) {
  const [date, setDate] = useState(todayStr());
  const [cfg, setCfg] = useState<Config | null>(null); const [day, setDay] = useState<DayData | null>(null);
  useProductionDay(cfg, date, (d) => setDate(d), true, station.lineId);
  useEffect(() => { if (cfg) load(); }, [date]);
  const [ask, setAsk] = useState<{ slot: string; label: string; units: number; target: number } | null>(null);
  const [hourWhy, setHourWhy] = useState<Record<string, string>>({});
  const [slot, setSlot] = useState(""); const [units, setUnits] = useState(""); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const load = () => Promise.all([api<Config>("/config"), api<DayData>("/day?date=" + date)]).then(([c, d]) => { setCfg(c); setDay(d); }).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const dcfg = cfg ? cfgForDay(cfg, date) : null;
  const line = cfg ? cfg.lines.find((l) => l.id === station.lineId) : null;
  const slots = dcfg ? dcfg.slots : [];
  const scored = new Map((day ? day.scores : []).filter((s) => s.lineId === station.lineId).map((s) => [s.slotId, s.value]));
  useEffect(() => { if (!slot && slots.length) { const next = slots.find((s) => !scored.has(s.id)) || slots[slots.length - 1]; setSlot(next.id); } }, [slots.length, day]);
  useEffect(() => { setUnits(scored.has(slot) ? String(scored.get(slot)) : ""); }, [slot, day]);
  const target = day && day.targets && day.targets[station.lineId] ? (day.targets[station.lineId] as any).target : null;
  useEffect(() => { api<{ rows: { lineId: string; slotId: string; reason: string }[] }>("/losses/hours?date=" + date).then((r) => setHourWhy(Object.fromEntries(r.rows.filter((x) => x.lineId === station.lineId).map((x) => [x.slotId, x.reason])))).catch(() => undefined); }, [date, day]);
  const saveHour = async () => {
    setErr(""); setMsg(""); setAsk(null);
    try {
      const saved: any = await api("/score", { method: "PUT", body: JSON.stringify({ date, lineId: station.lineId, slotId: slot, value: units === "" ? null : Number(units) }) });
      if (saved && saved.queued) { setMsg("No signal. " + units + " units are saved on this tablet and will be sent when the signal returns."); return; }
      const lab = (slots.find((s) => s.id === slot) || { label: slot, minutes: 60 }) as any;
      setMsg("Saved: " + units + " units for " + lab.label + ".");
      const fresh = await api<DayData>("/day?date=" + date);
      await load();
      // An hour under target is asked about, as on Enter scores: the main reason stays under the hour.
      const hourTarget = fresh.targets && fresh.targets[station.lineId] ? fresh.targets[station.lineId].target * ((lab.minutes === undefined ? 60 : lab.minutes) / 60) : 0;
      if (units !== "" && hourTarget > 0 && cfg && needsReason(Number(units) / hourTarget, cfg) && !hourWhy[slot]) setAsk({ slot, label: lab.label, units: Number(units), target: Math.round(hourTarget) });
      if (units !== "" && hourTarget > 0 && cfg && !needsReason(Number(units) / hourTarget, cfg) && hourWhy[slot]) { await api("/losses/hours", { method: "PUT", body: JSON.stringify({ date, lineId: station.lineId, slotId: slot, reason: "" }) }); setHourWhy((w) => ({ ...w, [slot]: "" })); }
    } catch (e: any) { setErr(e.message); }
  };
  const pickWhy = async (reason: string) => {
    if (!ask) return;
    try { await api("/losses/hours", { method: "PUT", body: JSON.stringify({ date, lineId: station.lineId, slotId: ask.slot, reason }) }); setHourWhy((w) => ({ ...w, [ask.slot]: reason })); setMsg("Saved: " + ask.units + " units for " + ask.label + ", short because: " + reason + "."); setAsk(null); } catch (e: any) { setErr(e.message); }
  };
  if (!cfg || !line) return <div className="text-sm text-gray-600">{err || "Loading..."}</div>;
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-semibold" data-testid="line-name">{line.name}</h1>
      {err && <div className="rounded border border-red-300 bg-red-50 p-3 text-red-800" data-testid="kiosk-error">{err}</div>}
      {msg && <div className="rounded border border-green-300 bg-green-50 p-3 text-green-800" data-testid="kiosk-ok">{msg}</div>}

      <section className="rounded-lg border border-gray-200 bg-white p-4">
        <h2 className="mb-2 text-lg font-semibold">This hour's units</h2>
        <div className="mb-3 flex flex-wrap gap-2" role="tablist">{slots.map((s) => <button key={s.id} role="tab" aria-selected={slot === s.id} onClick={() => setSlot(s.id)} className={"min-h-[44px] rounded-lg border px-3 text-sm " + (slot === s.id ? "border-primary bg-primary text-primary-foreground" : scored.has(s.id) ? "border-green-400 bg-green-50" : "border-gray-300 bg-white")} data-testid={"slot-" + s.id}>{s.label}{scored.has(s.id) ? ": " + scored.get(s.id) : ""}{hourWhy[s.id] ? " (" + hourWhy[s.id] + ")" : ""}</button>)}</div>
        <div className="flex flex-wrap items-center gap-3">
          <button className={btn + " bg-gray-200"} onClick={() => setUnits(String(Math.max(0, Number(units || 0) - 5)))} aria-label="Five fewer">-5</button>
          <input aria-label="Units this hour" inputMode="numeric" className="h-14 w-32 rounded-lg border-2 border-gray-300 text-center text-3xl font-semibold" value={units} onChange={(e) => setUnits(e.target.value.replace(/[^0-9]/g, ""))} />
          <button className={btn + " bg-gray-200"} onClick={() => setUnits(String(Number(units || 0) + 5))} aria-label="Five more">+5</button>
          <button className={btn + " bg-primary text-primary-foreground disabled:opacity-40"} disabled={!slot || units === ""} onClick={saveHour}>Save the hour</button>
          {target !== null && <span className="text-sm text-gray-600">Target about {Math.round(target)} an hour</span>}
        </div>
      </section>

      {ask && <section className="rounded-lg border-2 border-amber-400 bg-amber-50 p-4" data-testid="why-short">
        <h2 className="mb-1 text-lg font-semibold">{ask.label} was {ask.units} against about {ask.target}. Why was it short?</h2>
        <div className="mb-3 text-sm text-gray-600">Pick the main reason. If the target itself is wrong, say so.</div>
        <div className="flex flex-wrap gap-2">{hourReasonsOf(cfg).map((r) => <button key={r} className={btn + " border-2 border-amber-500 bg-white"} onClick={() => pickWhy(r)}>{r}</button>)}<button className={btn + " bg-gray-200"} onClick={() => setAsk(null)} data-testid="why-skip">Not now</button></div>
      </section>}
      <section className="rounded-lg border border-gray-200 bg-white p-4"><h2 className="mb-2 text-lg font-semibold">Stoppages</h2><div className="mb-2"><RaiseCall lineId={station.lineId} stationId={String(station.id)} /></div><Stoppages lineId={station.lineId} date={date} reasons={lostReasonsOf(cfg).map((r) => r.reason)} onChange={load} /></section>
      <StartCheck lineId={station.lineId} date={date} who={who} />
      <WorkInstructions lineId={station.lineId} date={date} />
      <Breakdown lineId={station.lineId} who={who} />
      <Bundles who={who} />
      <a href="/robot/tv" target="_blank" rel="noreferrer" className="inline-block text-primary underline" data-testid="line-board">Open the line board</a>
    </div>
  );
}

// A machine that broke down: pick the machine on this line and what is wrong. The mechanic closes it; the minutes go into the line's lost time.
function Breakdown({ lineId, who }: { lineId: string; who: string }) {
  const [open, setOpen] = useState(false); const [machines, setMachines] = useState<any[]>([]); const [reasons, setReasons] = useState<any[]>([]);
  const [machineId, setMachineId] = useState(""); const [reasonId, setReasonId] = useState(""); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  useEffect(() => { if (!open) return; maintenanceApi<any[]>("/machines?status=in_service&lineId=" + encodeURIComponent(lineId)).then(setMachines).catch((e) => setErr(e.message)); maintenanceApi<any>("/lookups").then((l) => setReasons(l.reasons || [])).catch(() => undefined); }, [open, lineId]);
  const go = async () => { setErr(""); setMsg(""); try { const r = await maintenanceApi<any>("/breakdowns", send("POST", { machineId, reasonId, operator: who, operatorsAffected: 1 })); setMsg(r.brNo + " reported. The mechanic has been told."); setOpen(false); setMachineId(""); setReasonId(""); } catch (e: any) { setErr(e.message); } };
  return (
    <section className="rounded-lg border border-amber-300 bg-amber-50 p-4">
      <button className={btn + " border-2 border-amber-500 bg-white"} onClick={() => setOpen(!open)} data-testid="kiosk-broke">{open ? "Cancel" : "A machine broke down"}</button>
      {msg && <div className="mt-3 rounded border border-green-300 bg-green-50 p-2 text-green-800" data-testid="kiosk-breakdown-ok">{msg}</div>}
      {err && <div className="mt-3 rounded border border-red-300 bg-red-50 p-2 text-red-800">{err}</div>}
      {open && <div className="mt-3 grid gap-3 md:grid-cols-3">
        <select aria-label="Machine" className="h-12 rounded border border-gray-300 px-2 text-lg" value={machineId} onChange={(e) => setMachineId(e.target.value)}><option value="">Which machine</option>{machines.map((m) => <option key={m.id} value={m.id}>{m.assetNo} {m.typeName}</option>)}</select>
        <select aria-label="What is wrong" className="h-12 rounded border border-gray-300 px-2 text-lg" value={reasonId} onChange={(e) => setReasonId(e.target.value)}><option value="">What is wrong</option>{reasons.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        <button className={btn + " bg-primary text-primary-foreground disabled:opacity-40"} disabled={!machineId || !reasonId} onClick={go}>Report it</button></div>}
    </section>
  );
}

// Bundle tickets: scan the ticket (a barcode scanner types it and presses Enter), say whether it is going on the line or coming off, and for off say how many were rejected and why.
function Bundles({ who }: { who: string }) {
  const [mode, setMode] = useState<"on" | "off">("on"); const [raw, setRaw] = useState(""); const [pending, setPending] = useState<any>(null);
  const [rej, setRej] = useState("0"); const [reason, setReason] = useState(""); const [names, setNames] = useState<string[]>([]); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  useEffect(() => { qualityApi<any>("/defect-names").then((d) => setNames(d.names || [])).catch(() => undefined); }, []);
  const scan = async () => {
    setErr(""); setMsg(""); setPending(null);
    const p = parseBundleScan(raw); setRaw("");
    if (!p || !p.runId) { setErr("Scan the whole ticket: that does not say which run it is from."); return; }
    try {
      const run = await api<any>("/bundles/" + p.runId); const b = run.bundles.find((x: any) => x.no === p.no);
      if (!b) { setErr("Bundle " + String(p.no).padStart(3, "0") + " is not in that run."); return; }
      if (mode === "on") { const r = await api<any>("/bundles/" + p.runId + "/scan", { method: "POST", body: JSON.stringify({ no: p.no, event: "on" }) }); setMsg(r.already ? "Bundle " + String(p.no).padStart(3, "0") + " was already on the line." : "Bundle " + String(p.no).padStart(3, "0") + " is on the line."); return; }
      setPending({ runId: p.runId, no: p.no, qty: b.qty, size: b.size }); setRej("0"); setReason("");
    } catch (e: any) { setErr(e.message); }
  };
  const finish = async () => {
    setErr(""); setMsg("");
    try {
      const r = Number(rej || 0);
      await api("/bundles/" + pending.runId + "/scan", { method: "POST", body: JSON.stringify({ no: pending.no, event: "off", rejects: r, perfects: pending.qty - r, sorter: who }) });
      if (r > 0) await qualityApi("/bundle-rejects", send("POST", { runId: pending.runId, bundleNo: pending.no, qty: r, reason, stage: "line", operator: who }));
      setMsg("Bundle " + String(pending.no).padStart(3, "0") + " is off the line: " + (pending.qty - r) + " perfect, " + r + " rejected."); setPending(null);
    } catch (e: any) { setErr(e.message); }
  };
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4">
      <h2 className="mb-2 text-lg font-semibold">Bundle tickets</h2>
      <div className="mb-3 flex gap-2">{(["on", "off"] as const).map((m) => <button key={m} className={btn + " " + (mode === m ? "bg-primary text-primary-foreground" : "bg-gray-200")} aria-pressed={mode === m} onClick={() => { setMode(m); setPending(null); }} data-testid={"mode-" + m}>{m === "on" ? "On the line" : "Off the line"}</button>)}</div>
      <input aria-label="Scan a bundle ticket" autoFocus className="h-14 w-full rounded-lg border-2 border-gray-300 px-3 text-xl" placeholder="Scan the ticket" value={raw} onChange={(e) => setRaw(e.target.value)} onKeyDown={(e) => e.key === "Enter" && scan()} />
      {msg && <div className="mt-3 rounded border border-green-300 bg-green-50 p-3 text-lg text-green-800" data-testid="bundle-ok">{msg}</div>}
      {err && <div className="mt-3 rounded border border-red-300 bg-red-50 p-3 text-lg text-red-800" data-testid="bundle-error">{err}</div>}
      {pending && <div className="mt-3 rounded-lg border-2 border-primary p-3" data-testid="bundle-off-panel">
        <div className="mb-2 text-lg">Bundle {String(pending.no).padStart(3, "0")}, size {pending.size}, {pending.qty} garments</div>
        <div className="flex flex-wrap items-center gap-3"><label className="text-sm">Rejected<input aria-label="Rejected garments" inputMode="numeric" className="ml-2 h-12 w-24 rounded border border-gray-300 text-center text-xl" value={rej} onChange={(e) => setRej(e.target.value.replace(/[^0-9]/g, ""))} /></label>
          {Number(rej) > 0 && <select aria-label="Reject reason" className="h-12 rounded border border-gray-300 px-2 text-lg" value={reason} onChange={(e) => setReason(e.target.value)}><option value="">Why</option>{names.map((n) => <option key={n}>{n}</option>)}</select>}
          <button className={btn + " bg-primary text-primary-foreground disabled:opacity-40"} disabled={Number(rej) > pending.qty || (Number(rej) > 0 && !reason)} onClick={finish}>Take it off the line</button></div></div>}
    </section>
  );
}

// The operations of the style the line is running today, with the instruction for each (from the style's operation bulletin). Closed until opened, so the screen stays short.
function WorkInstructions({ lineId, date }: { lineId: string; date: string }) {
  const [ops, setOps] = useState<{ name: string; seconds: string; instruction?: string; machineTypeId: string }[]>([]);
  const [run, setRun] = useState<{ orderNo: string; style: string } | null>(null);
  const [std, setStd] = useState<{ imagePath: string; spec: { code: string; name: string; tolMinus: number | null; tolPlus: number | null }[] }>({ imagePath: "", spec: [] });
  useEffect(() => {
    let live = true;
    fetch("/api/robot/ext/run?date=" + date).then((r) => (r.ok ? r.json() : null)).then(async (j) => {
      const mine = j && j.runs ? j.runs[lineId] : null;
      if (!mine || !mine.orderId) { if (live) { setRun(null); setOps([]); } return; }
      const b = await fetch("/api/plm/bulletin/by-order/" + mine.orderId).then((r) => (r.ok ? r.json() : { operations: [] }));
      if (live) { setRun({ orderNo: mine.orderNo, style: mine.style }); setOps(b.operations || []); setStd({ imagePath: b.imagePath || "", spec: b.specPoints || [] }); }
    }).catch(() => undefined);
    return () => { live = false; };
  }, [lineId, date]);
  if (!run || !ops.length) return null;
  return (
    <details className="rounded-lg border border-gray-200 bg-white p-4" data-testid="work-instructions">
      <summary className="cursor-pointer text-lg font-semibold">Work instructions: {run.style} ({run.orderNo})</summary>
      {std.imagePath && <img src={std.imagePath} alt="The approved sample" className="mt-2 max-h-48 rounded border border-gray-200" />}
      {std.spec.length > 0 && <div className="mt-2 text-xs text-gray-700" data-testid="point-of-use-spec"><b>Points of measure:</b> {std.spec.map((p) => p.code + " " + p.name + (p.tolPlus !== null ? " (+" + p.tolPlus + "/-" + (p.tolMinus ?? "") + ")" : "")).join("; ")}</div>}
      <ol className="mt-2 list-decimal space-y-1 pl-6 text-sm">{ops.map((o, i) => <li key={i}><b>{o.name}</b> <span className="text-gray-500">{Math.round(Number(o.seconds))} s</span>{o.instruction ? <div className="text-gray-700">{o.instruction}</div> : null}</li>)}</ol>
    </details>
  );
}

// The start-of-shift check: a few ticks for each kind of machine on the line. A tick that is not OK raises a call for the mechanic. Done once a day; the card says when it is done.
function StartCheck({ lineId, date, who }: { lineId: string; date: string; who: string }) {
  const [d, setD] = useState<any>(null); const [res, setRes] = useState<Record<string, boolean>>({}); const [msg, setMsg] = useState("");
  const load = () => fetch("/api/maintenance/checks?lineId=" + lineId + "&date=" + date).then((r) => (r.ok ? r.json() : null)).then(setD).catch(() => undefined);
  useEffect(() => { load(); }, [lineId, date]);
  if (!d || !d.types || d.types.length === 0 || d.types.every((t: any) => t.items.length === 0)) return null;
  const items = d.types.flatMap((t: any) => t.items.map((i: any) => ({ ...i, typeId: t.machineTypeId, typeName: t.machineTypeName })));
  const send = async () => {
    const results = items.map((i: any) => ({ typeId: i.typeId, itemId: i.id, ok: res[i.id] !== false }));
    const r = await queueingFetch("/api/maintenance/checks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lineId, date, by: who, results }) }).then((x) => x.json()).catch(() => null);
    setMsg(r && r.failed ? r.failed + " problem" + (r.failed === 1 ? "" : "s") + " reported to the mechanic." : "Check saved. Thank you."); load();
  };
  return (
    <details className="rounded-lg border border-gray-200 bg-white p-4" open={!d.complete} data-testid="start-check">
      <summary className="cursor-pointer text-lg font-semibold">Start-of-shift check {d.complete ? "(done)" : ""}</summary>
      <div className="mt-2 space-y-1">
        {d.types.map((t: any) => <div key={t.machineTypeId}><div className="text-sm font-medium">{t.machineTypeName}</div>{t.items.map((i: any) => <label key={i.id} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" className="h-5 w-5" checked={res[i.id] !== undefined ? res[i.id] : i.ok !== false} onChange={(e) => setRes((p) => ({ ...p, [i.id]: e.target.checked }))} data-testid="check-item" />{i.text}{i.ok === false && <span className="text-xs text-red-700">(reported)</span>}</label>)}</div>)}
      </div>
      <div className="mt-2 flex items-center gap-3"><button className="rounded-lg bg-primary px-4 py-2 text-primary-foreground" onClick={send} data-testid="check-send">Save the check</button><span className="text-xs text-gray-600">Untick anything that is not OK.</span>{msg && <span className="text-sm text-green-700">{msg}</span>}</div>
    </details>
  );
}
