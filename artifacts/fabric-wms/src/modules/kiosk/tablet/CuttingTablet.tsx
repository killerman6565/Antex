import { useEffect, useState, type ReactNode } from "react";
import { cuttingApi, rootApi, send } from "@/lib/erpApi";
import { api as robotApi } from "@/modules/robot/lib/api";
import { printBundleTickets } from "@/lib/bundlePrint";
import { Tile, TileGrid, PagedTiles, NumPad, ScanPanel, Step, emojiFor, useClock } from "@/modules/kiosk/tablet/ui";
import { Lead } from "@/modules/kiosk/tablet/pic";
import { type TabletProps as Props, Loading, needName, useDone } from "@/modules/kiosk/tablet/common";

// The cutting table. Pick the cut sheet, then the jobs in the order they happen: laying (start, lay the plies by roll, stop), cutting (start, stop, say why if it ran long), then the garments cut
// by size, the bundle tickets and any recut. Each button opens a short run of one-decision screens and ends with a green tick. A sheet whose fabric is not issued shows as waiting for fabric.
const hhmm = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
const minsSince = (iso: string | null | undefined, now: number) => (iso ? Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000)) : 0);
type SheetState = "waiting" | "laying" | "cutting" | "ready" | "cut";
const stateOf = (r: any): SheetState => (r.status === "DRAFT" ? "waiting" : r.layRunning ? "laying" : r.startedAt && !r.finishedAt ? "cutting" : r.finishedAt ? "cut" : "ready");
const RANK: Record<SheetState, number> = { laying: 0, cutting: 0, ready: 1, waiting: 2, cut: 3 };
const WHERE: [string, string, string][] = [["cutting", "Found in cutting", "✂️"], ["sewing", "Found in sewing", "🧵"], ["examining", "Found at examining", "🔍"]];

export function CuttingTablet({ who, setHomeHandler, stationId }: Props & { stationId?: string }) {
  const [rows, setRows] = useState<any[] | null>(null); const [selId, setSelId] = useState<number | null>(null); const [det, setDet] = useState<any>(null);
  const [scan, setScan] = useState(false); const [why, setWhy] = useState<any>(null); const [flow, setFlow] = useState<any>(null); const [val, setVal] = useState("");
  const [recutReasons, setRecutReasons] = useState<any[]>([]); const now = useClock(30000); const d = useDone();
  const load = () => cuttingApi<any[]>("/sheets").then((l) => setRows(l.filter((x) => ["DRAFT", "ISSUED"].includes(x.status)).sort((a, b) => RANK[stateOf(a)] - RANK[stateOf(b)]))).catch((e) => d.say(e.message, true));
  const reloadDet = (id: number | null = selId) => (id === null ? Promise.resolve() : cuttingApi<any>("/sheets/" + id).then(setDet).catch((e) => d.say(e.message, true)));
  useEffect(() => { load(); const t = window.setInterval(load, 30000); return () => window.clearInterval(t); }, []);
  useEffect(() => { setDet(null); setFlow(null); if (selId !== null) reloadDet(selId); }, [selId]);
  useEffect(() => { rootApi<any>("/reasons?kind=recut").then((j) => setRecutReasons((j.reasons || []).filter((x: any) => x.active !== false))).catch(() => undefined); }, []);
  useEffect(() => { setHomeHandler(flow ? () => setFlow(null) : selId !== null || scan ? () => { setSelId(null); setScan(false); } : null); return () => setHomeHandler(null); }, [flow, selId, scan]);
  const go = (f: any, v = "") => { setFlow(f); setVal(v); };
  const row = selId !== null && rows ? rows.find((r) => r.id === selId) : null;
  const wrap = (n: ReactNode) => <>{n}{d.el}</>;
  // Every save carries who is at the tablet: the name is asked for before a run of screens starts, and checked again at the save.
  const named = (fn: () => void) => () => { if (!who) d.say(needName, true); else fn(); };
  const act = async (fn: () => Promise<string | null>) => {
    if (!who) { d.say(needName, true); return; }
    try { const m = await fn(); setFlow(null); if (m) d.say(m); await Promise.all([load(), reloadDet()]); } catch (e: any) { d.say(e.message, true); }
  };
  const post = (path: string, body: unknown) => cuttingApi<any>("/sheets/" + selId + path, send("POST", body));

  if (!rows) return <Loading />;
  if (why) return wrap(<Step title={why.jobNo + " took " + why.minutes + " min (about " + why.expected + "). Why?"} emoji="⏱️" onBack={() => setWhy(null)}><PagedTiles items={why.reasons} perPage={8} cols={4} render={(r: string) => <Tile key={r} emoji={emojiFor(r)} label={r} small tone="amber" onClick={async () => { try { await cuttingApi("/sheets/" + why.id + "/reason", send("POST", { reason: r })); d.say("Thank you. " + why.jobNo + " finished."); setWhy(null); load(); } catch (e: any) { d.say(e.message, true); } }} />} /></Step>);
  if (scan) return wrap(<Step title="Scan the cut sheet" emoji="✂️" onBack={() => setScan(false)}><ScanPanel emoji="🏷️" prompt="Scan the cut sheet" onScan={(c) => { const f = rows.find((r) => String(r.jobNo).toLowerCase() === c.trim().toLowerCase()); if (f) { setSelId(f.id); setScan(false); } else d.say("No cut sheet " + c, true); }} /></Step>);

  if (row) {
    const st = stateOf(row); const back = () => setFlow(null);
    const rolls: any[] = det ? det.lines.flatMap((l: any) => l.issued.map((x: any) => ({ ...x, fabric: l.type, left: Math.round((x.metres - x.usedInLays) * 100) / 100 }))) : [];
    const units: any[] = det ? det.units : []; const sizes: string[] = Array.from(new Set(units.map((u: any) => String(u.size))));
    const lays: any[] = det ? det.lays : []; const runs: any[] = det ? det.bundleRuns : [];
    const printRun = async (runId: number) => {
      try { const j = await robotApi<any>("/bundles/" + runId); if (!printBundleTickets(j.run, j.bundles)) d.say("The print window was blocked. Allow pop-ups for this page and try again.", true); else setFlow(null); } catch (e: any) { d.say(e.message, true); }
    };

    // ---- laying: roll, metres, centimetres, plies; the lay is saved, and laying stops when it was the stop button that started the run of screens
    if (flow && flow.k === "layRoll") return wrap(<Step title={flow.stop ? "Stop laying: which roll?" : "Add a lay: which roll?"} emoji="📚" onBack={back}>
      <PagedTiles items={rolls} perPage={8} cols={4} empty="No rolls issued to this sheet" render={(x: any) => <Tile key={x.rollId} emoji="🧵" label={x.rollId} sub={x.left + " m left"} small tone="gray" onClick={() => go({ ...flow, k: "layM", roll: x }, "")} />} /></Step>);
    if (flow && flow.k === "layM") return wrap(<Step title={flow.roll.rollId + ": metres used"} emoji="📏" onBack={() => go({ ...flow, k: "layRoll" })}>
      <NumPad value={val} onChange={setVal} onOk={() => go({ ...flow, k: "layCm", m: Number(val) }, "0")} okLabel="Next" label="Whole metres used in this lay" hint={flow.roll.left + " m left on the roll"} max={4} /></Step>);
    if (flow && flow.k === "layCm") return wrap(<Step title={flow.roll.rollId + ": and centimetres"} emoji="📏" onBack={() => go({ ...flow, k: "layM" }, String(flow.m))}>
      <NumPad value={val} onChange={setVal} onOk={() => { const cm = Number(val || 0); if (cm > 99) { d.say("Centimetres go from 0 to 99.", true); return; } go({ ...flow, k: "layPlies", metres: Math.round((flow.m + cm / 100) * 100) / 100 }, ""); }} okLabel="Next" label="Extra centimetres (0 if none)" max={2} /></Step>);
    if (flow && flow.k === "layPlies") return wrap(<Step title={flow.metres + " m from " + flow.roll.rollId} emoji="📚" onBack={() => go({ ...flow, k: "layCm" }, "0")}>
      <NumPad value={val} onChange={setVal} okLabel="Save the lay" label="How many plies (layers) in this lay?" max={3} onOk={() => act(async () => {
        if (!(flow.metres > 0)) throw new Error("Enter the metres used.");
        await post("/lays", { rollId: flow.roll.rollId, metres: flow.metres, plies: Number(val), cutBy: who, by: who, fromLaying: true });
        if (flow.stop) { const r = await post("/laying/stop", { by: who }); return "Lay saved. Laying stopped after " + r.totalMinutes + " min."; }
        return "Lay saved: " + flow.metres + " m, " + val + " plies.";
      })} /></Step>);

    // ---- garments cut, by colour and size
    if (flow && flow.k === "units") return wrap(<Step title="Garments cut: which size?" emoji="✂️" onBack={back}>
      <PagedTiles items={units} perPage={12} cols={4} empty="No sizes on this cut sheet" render={(u: any) => <Tile key={u.colourwayId + u.size} emoji="👕" label={u.colour + " " + u.size} sub={"cut " + u.cut + " of " + u.ordered} small tone={u.cut >= u.ordered && u.ordered > 0 ? "green" : "gray"} onClick={() => go({ k: "unitsPad", u }, u.cut > 0 ? String(u.cut) : "")} />} /></Step>);
    if (flow && flow.k === "unitsPad") return wrap(<Step title={flow.u.colour + " " + flow.u.size} emoji="✂️" onBack={() => go({ k: "units" })}>
      <NumPad value={val} onChange={setVal} okLabel="Save" label="Garments cut" hint={flow.u.ordered + " ordered"} max={5} onOk={() => act(async () => {
        const cut = Number(val), rej = Math.min(flow.u.rejects, cut), perf = Math.min(flow.u.perfects, cut - rej);
        await cuttingApi("/sheets/" + selId + "/units", send("PUT", { by: who, rows: [{ colourwayId: flow.u.colourwayId, size: flow.u.size, cut, perfects: perf, rejects: rej }] }));
        return cut + " " + flow.u.colour + " " + flow.u.size + " saved.";
      })} /></Step>);

    // ---- bundle tickets (several colours: one run each) and making the bundles when there are none yet
    if (flow && flow.k === "tickets") return wrap(<Step title="Which colour?" emoji="🖨️" onBack={back}>
      <PagedTiles items={runs} perPage={8} cols={4} render={(r: any) => <Tile key={r.id} emoji="🖨️" label={r.colour || "Run " + r.id} sub={r.bundles + " bundles"} small tone="blue" onClick={() => printRun(r.id)} />} /></Step>);
    if (flow && flow.k === "bundleSize") return wrap(<Step title="Make the bundles" emoji="📦" onBack={back}>
      <NumPad value={val} onChange={setVal} okLabel="Make bundles" label="Garments in each bundle" max={3} onOk={() => act(async () => {
        const r = await post("/bundles", { bundleSize: Number(val), by: who });
        return "Bundles made from the " + r.basis + ". Touch Bundle tickets to print them.";
      })} /></Step>);

    // ---- report a recut: size, garments, reason, where it was found, metres of fabric
    if (flow && flow.k === "rcSize") return wrap(<Step title="Recut: which size?" emoji="✂️" onBack={back}>
      <PagedTiles items={[...sizes, ""]} perPage={8} cols={4} render={(s: string) => <Tile key={s || "any"} emoji="👕" label={s || "Not sure"} small tone="gray" onClick={() => go({ k: "rcQty", size: s }, "")} />} /></Step>);
    if (flow && flow.k === "rcQty") return wrap(<Step title={"Recut" + (flow.size ? " " + flow.size : "")} emoji="✂️" onBack={() => go({ k: "rcSize" })}>
      <NumPad value={val} onChange={setVal} onOk={() => go({ ...flow, k: "rcWhy", qty: Number(val) })} okLabel="Next" label="How many garments to cut again?" max={4} okDisabled={!(Number(val) >= 1)} /></Step>);
    if (flow && flow.k === "rcWhy") return wrap(<Step title={flow.qty + " to recut. Why?"} emoji="🤔" onBack={() => go({ ...flow, k: "rcQty" }, String(flow.qty))}>
      <PagedTiles items={recutReasons} perPage={8} cols={4} empty="No recut reasons set up" render={(r: any) => <Tile key={r.id} emoji={emojiFor(r.name)} label={r.name} small tone="amber" onClick={() => go({ ...flow, k: "rcWhere", reason: r })} />} /></Step>);
    if (flow && flow.k === "rcWhere") return wrap(<Step title="Where was it found?" emoji="🔍" onBack={() => go({ ...flow, k: "rcWhy" })}>
      <TileGrid cols={3}>{WHERE.map(([k, l, e]) => <Tile key={k} emoji={e} label={l} tone="gray" onClick={() => go({ ...flow, k: "rcM", foundAt: k }, "0")} />)}</TileGrid></Step>);
    if (flow && flow.k === "rcM") return wrap(<Step title="Fabric for the recut" emoji="📏" onBack={() => go({ ...flow, k: "rcWhere" })}>
      <NumPad value={val} onChange={setVal} okLabel="Save the recut" label="Metres of fabric used (0 if not known)" max={4} onOk={() => act(async () => {
        const r = await cuttingApi<any>("/recuts", send("POST", { cutSheetId: selId, size: flow.size, qty: flow.qty, reasonId: flow.reason.id, foundAt: flow.foundAt, fabricM: Number(val || 0), foundBy: who, by: who, note: "Reported from the cutting tablet" }));
        return "Recut saved: " + flow.qty + " garments. Cost R" + Math.round(r.cost || 0) + ".";
      })} /></Step>);

    // ---- the cut sheet's own screen
    const waiting = st === "waiting"; const layingNow = st === "laying"; const cuttingNow = st === "cutting"; const finished = st === "cut";
    const status = layingNow ? "Laying since " + hhmm(row.layStartedAt) + " · " + minsSince(row.layStartedAt, now) + " min" + (row.layer ? " · " + row.layer : "")
      : cuttingNow ? "Cutting since " + hhmm(row.startedAt) + " · " + minsSince(row.startedAt, now) + " min" + (row.expectedMinutes ? " of about " + row.expectedMinutes : "") + (row.cutter ? " · " + row.cutter : "")
      : finished ? "Cutting finished at " + hhmm(row.finishedAt) : waiting ? "" : "Ready to lay and cut";
    const trimsWait = !waiting && !["none", "picked", "closed"].includes(String(row.trims));
    return wrap(<Step title={row.jobNo} emoji="✂️" onBack={() => setSelId(null)}>
      <div className="flex h-full min-h-0 flex-col gap-2">
        <div className="shrink-0 rounded-2xl border-4 border-gray-300 bg-white px-4 py-2 text-2xl" data-testid="cut-sheet-head"><b>{row.style}</b> · {row.customer}<div className="text-lg text-gray-600">{row.orderNo} · {row.unitsRequired} garments · due {row.due}{lays.length ? " · " + lays.length + " lay" + (lays.length === 1 ? "" : "s") + ", " + (det ? det.layMetres : 0) + " m" : ""}</div>
          {status && <div className={"text-xl font-semibold " + (layingNow || cuttingNow ? "text-blue-800" : "text-gray-700")} data-testid="cut-status">{status}</div>}
          {trimsWait && <div className="text-lg font-semibold text-amber-800">Trims are not picked yet ({String(row.trims)})</div>}</div>
        <div className="min-h-0 flex-1">{waiting ? <TileGrid cols={1}><Tile emoji="⏳" label="Waiting for fabric" sub="The fabric is not issued yet. Ask the fabric store." tone="amber" disabled /></TileGrid>
          : <TileGrid cols={4}>
            <Tile small emoji="📚" label="Start laying" tone="green" disabled={layingNow || cuttingNow || finished} onClick={named(() => act(async () => { await post("/laying/start", { cutter: who, by: who, stationId }); return row.jobNo + ": laying started"; }))} />
            <Tile small emoji="🏁" label="Stop laying" sub="Roll, metres, plies" tone="red" disabled={!layingNow} onClick={named(() => go({ k: "layRoll", stop: true }))} />
            <Tile small emoji="▶️" label="Start cutting" tone="green" disabled={layingNow || cuttingNow || finished} onClick={named(() => act(async () => { const r: any = await post("/start", { cutter: who, stationId }); return row.jobNo + ": cutting started" + (r && r.expectedMinutes ? ". About " + r.expectedMinutes + " minutes." : "") + (r && r.endedPrevious ? " The last job was ended." : ""); }))} />
            <Tile small emoji="🏁" label="Stop cutting" tone="red" disabled={!cuttingNow} onClick={named(() => act(async () => {
              const r: any = await post("/finish", { cutter: who, stationId });
              if (r && r.over) { setWhy({ id: row.id, jobNo: row.jobNo, minutes: r.minutes, expected: r.expectedMinutes, reasons: r.reasons || [] }); return null; }
              return row.jobNo + ": cutting finished" + (r && r.minutes ? " in " + r.minutes + " min" : "");
            }))} />
            <Tile small emoji="📚" label="Add a lay" sub="One more roll" tone="gray" disabled={finished || cuttingNow} onClick={named(() => go({ k: "layRoll", stop: false }))} />
            <Tile small emoji="✂️" label="Garments cut" sub="By size" tone="gray" onClick={named(() => go({ k: "units" }))} />
            <Tile small emoji="🖨️" label="Bundle tickets" sub={runs.length ? "Print them" : "Make the bundles"} tone="blue" onClick={() => (runs.length === 1 ? printRun(runs[0].id) : runs.length > 1 ? go({ k: "tickets" }) : named(() => go({ k: "bundleSize" }, "12"))())} />
            <Tile small emoji="🔄" label="Report a recut" sub="Cut again" tone="amber" onClick={named(() => go({ k: "rcSize" }))} />
          </TileGrid>}</div>
      </div></Step>);
  }

  const running = rows.filter((r) => ["laying", "cutting"].includes(stateOf(r)));
  return wrap(<Step title="Which job?" emoji="✂️" right={<button type="button" className="h-full rounded-2xl border-4 border-blue-600 bg-blue-100 px-5 text-2xl font-semibold" onClick={() => setScan(true)} data-testid="cut-scan"><Lead>📷 Scan</Lead></button>}>
    <div className="flex h-full min-h-0 flex-col gap-2">
      {running.length > 0 && <div className="shrink-0 rounded-2xl border-4 border-blue-500 bg-blue-50 px-4 py-1.5 text-xl font-semibold text-blue-950" data-testid="cut-running">Running now: {running.map((r) => r.jobNo + " " + (r.layRunning ? "laying since " + hhmm(r.layStartedAt) : "cutting since " + hhmm(r.startedAt))).join(" · ")}</div>}
      <div className="min-h-0 flex-1"><PagedTiles items={rows} perPage={6} empty="No cut sheets waiting" render={(r) => { const s = stateOf(r); return <Tile key={r.id} emoji={s === "laying" ? "📚" : s === "cutting" ? "✂️" : s === "cut" ? "🏁" : s === "waiting" ? "⏳" : "🧵"} label={r.jobNo} sub={s === "waiting" ? "Waiting for fabric" : s === "laying" ? "Laying since " + hhmm(r.layStartedAt) : s === "cutting" ? "Cutting since " + hhmm(r.startedAt) : s === "cut" ? "Cut. " + r.style : r.style + " · " + r.customer} tone={s === "laying" || s === "cutting" ? "blue" : s === "ready" ? "green" : s === "waiting" ? "amber" : "gray"} small onClick={() => setSelId(r.id)} />; }} /></div>
    </div></Step>);
}
