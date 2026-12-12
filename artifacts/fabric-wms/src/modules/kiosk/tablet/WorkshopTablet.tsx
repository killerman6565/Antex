import { useEffect, useState, type ReactNode } from "react";
import { maintenanceApi, send } from "@/lib/erpApi";
import { Tile, TileGrid, PagedTiles, NumPad, ScanPanel, Step, emojiFor, useClock } from "@/modules/kiosk/tablet/ui";
import { type TabletProps as Props, Loading, needName, useDone } from "@/modules/kiosk/tablet/common";

// The mechanic's tablet. Four big buttons: machines waiting (close a breakdown with what was done and the parts used), report a breakdown (scan the machine or pick the line),
// the service due list (tap one to record it done), and find a machine (scan its label). Each ends with a green tick; nothing is typed except by a scanner.
const FIXES = ["Changed the needle", "Adjusted the tension", "Replaced a part", "Cleaned and oiled", "Restarted it", "Other repair"];
const STATUS_WORD: Record<string, string> = { in_service: "Working", in_repair: "Broken, in repair", spare: "Spare", disposed: "Disposed" };
type Scr = "home" | "waiting" | "fix" | "parts" | "spare" | "qty" | "repHow" | "repScan" | "repLine" | "repMachine" | "repWhy" | "service" | "svc" | "svcFail" | "find" | "found";

export function WorkshopTablet({ who, setHomeHandler }: Props) {
  const [scr, setScr] = useState<Scr>("home"); const [rows, setRows] = useState<any[] | null>(null); const [due, setDue] = useState<any[]>([]); const [one, setOne] = useState<any>(null);
  const [fix, setFix] = useState(""); const [parts, setParts] = useState<{ itemId: string; name: string; qty: number }[]>([]); const [spares, setSpares] = useState<any[] | null>(null); const [spare, setSpare] = useState<any>(null); const [qty, setQty] = useState("");
  const [lk, setLk] = useState<any>({ lines: [], reasons: [] }); const [machine, setMachine] = useState<any>(null); const [lineMachines, setLineMachines] = useState<any[] | null>(null); const [svc, setSvc] = useState<any>(null); const [found, setFound] = useState<any>(null);
  const now = useClock(30000); const d = useDone();
  const load = () => Promise.all([maintenanceApi<any[]>("/breakdowns?status=open"), maintenanceApi<any>("/services/due?days=0").catch(() => ({ rows: [] }))]).then(([b, s]) => { setRows(b); setDue(s.rows || []); }).catch((e) => d.say(e.message, true));
  useEffect(() => { load(); const t = window.setInterval(load, 30000); return () => window.clearInterval(t); }, []);
  useEffect(() => { maintenanceApi<any>("/lookups").then(setLk).catch(() => undefined); }, []);
  useEffect(() => { setHomeHandler(scr === "home" ? null : () => { setScr("home"); setFound(null); }); return () => setHomeHandler(null); }, [scr]);
  const finish = (text: string) => { d.say(text); setScr("home"); setOne(null); setMachine(null); setSvc(null); setFound(null); setParts([]); load(); };
  const named = (fn: () => void) => () => { if (!who) d.say(needName, true); else fn(); };
  const mins = (b: any) => Math.max(0, Math.round((now - new Date(b.reportedAt).getTime()) / 60000));
  // The QR label opens the machine's page (a link ending in the asset number); the bar code is the asset number. Either finds the machine.
  const findMachine = async (raw: string): Promise<any | null> => {
    const m = /\/machines\/([^/?#]+)/.exec(raw); const code = (m ? decodeURIComponent(m[1]) : raw).trim();
    try { return await maintenanceApi<any>("/machines/" + encodeURIComponent(code)); } catch { /* not an id or asset number: try a search */ }
    const l = await maintenanceApi<any[]>("/machines?q=" + encodeURIComponent(code));
    return l.length === 1 ? l[0] : null;
  };
  const openFix = (b: any) => { setOne(b); setParts([]); setFix(""); setScr("fix"); };
  const closeIt = async () => {
    if (!who) { d.say(needName, true); return; }
    const left = [...parts];
    try {
      // The parts come off the one stock ledger first, one by one; a part already booked is not booked again if the close has to be tried again.
      while (left.length) { const p = left[0]; await maintenanceApi("/breakdowns/" + one.id + "/parts", send("POST", { itemId: p.itemId, qty: p.qty, by: who })); left.shift(); }
      await maintenanceApi("/breakdowns/" + one.id + "/close", send("POST", { mechanic: who, comment: fix, signature: who }));
      finish(one.assetNo + " is fixed." + (parts.length ? " " + parts.length + " part" + (parts.length === 1 ? "" : "s") + " booked." : "") + " The line is told.");
    } catch (e: any) { setParts(left); d.say(e.message, true); }
  };
  const report = async (reasonId: string, isOther: boolean) => {
    if (!who) { d.say(needName, true); return; }
    try { const b = await maintenanceApi<any>("/breakdowns", send("POST", { machineId: machine.id, reasonId, operator: who, operatorsAffected: 1, ...(isOther ? { comment: "Reported from the workshop tablet" } : {}) })); finish(b.brNo + " for " + machine.assetNo + " is on the list."); } catch (e: any) { d.say(e.message, true); }
  };
  const pickLine = async (lineId: string) => { setLineMachines(null); setScr("repMachine"); try { setLineMachines(await maintenanceApi<any[]>("/machines?status=in_service&lineId=" + encodeURIComponent(lineId))); } catch (e: any) { d.say(e.message, true); setScr("repLine"); } };
  const recordService = async (failedItem: string | null) => {
    if (!who) { d.say(needName, true); return; }
    try {
      const items: string[] = svc.checklist || [];
      const r = await maintenanceApi<any>("/services", send("POST", { machineId: svc.machineId, scheduleId: svc.scheduleId, by: who, checklistResult: items.map((i) => ({ item: i, ok: i !== failedItem })).concat(failedItem && !items.includes(failedItem) ? [{ item: failedItem, ok: false }] : []), notes: failedItem ? "Found not OK on the workshop tablet: " + failedItem : "" }));
      finish(svc.assetNo + ": " + svc.service + " done." + (r && r.nextDue ? " Next due " + r.nextDue + "." : ""));
    } catch (e: any) { d.say(e.message, true); }
  };
  const wrap = (n: ReactNode) => <>{n}{d.el}</>;

  if (!rows) return <Loading />;

  if (scr === "home") return wrap(<TileGrid cols={2}>
    <Tile emoji="🔧" label="Machines waiting" sub={rows.length ? "Fix them, oldest first" : "Nothing is broken"} tone={rows.length ? "red" : "green"} badge={rows.length} onClick={() => setScr("waiting")} />
    <Tile emoji="⚠️" label="Report a breakdown" sub="Scan the machine or pick the line" tone="amber" onClick={() => setScr("repHow")} />
    <Tile emoji="📅" label="Service due" sub={due.length ? due.length + " today or overdue" : "Nothing due today"} tone={due.some((x) => x.daysOverdue > 0) ? "red" : due.length ? "amber" : "gray"} badge={due.length} onClick={() => setScr("service")} />
    <Tile emoji="🔎" label="Find a machine" sub="Scan its label" tone="blue" onClick={() => setScr("find")} />
  </TileGrid>);

  // ---- machines waiting, and closing one: what was done, then the parts used
  if (scr === "waiting") return wrap(<Step title="Machines waiting for you" emoji="🔧" onBack={() => setScr("home")}><PagedTiles items={rows} perPage={6} empty="✅ Nothing is broken" render={(b) => <Tile key={b.id} emoji="🔧" label={b.assetNo} sub={b.lineName + " · " + b.reason} badge={mins(b) + " min"} small tone={mins(b) > 30 ? "red" : "amber"} onClick={() => openFix(b)} />} /></Step>);
  if (one && (scr === "fix" || scr === "parts" || scr === "spare" || scr === "qty")) {
    const head = (extra?: string) => <div className="shrink-0 rounded-2xl border-4 border-gray-300 bg-white p-3 text-2xl"><b>{one.reason}</b>{one.comment ? <span className="text-gray-600"> · {one.comment}</span> : null}<div className="text-lg text-gray-600">{one.typeName} · told by {one.operator || "the line"} · waiting {mins(one)} min{extra ? " · " + extra : ""}</div></div>;
    if (scr === "fix") return wrap(<Step title={one.assetNo + " · " + one.lineName} emoji="🔧" onBack={() => setScr("waiting")}>
      <div className="flex h-full min-h-0 flex-col gap-3">{head()}
        <div className="min-h-0 flex-1"><div className="mb-1 text-xl font-semibold">What did you do?</div><div className="h-[calc(100%-2rem)]"><TileGrid cols={3}>{FIXES.map((f) => <Tile key={f} emoji={emojiFor(f)} label={f} small tone="green" onClick={named(() => { setFix(f); setScr("parts"); })} />)}</TileGrid></div></div></div></Step>);
    if (scr === "parts") return wrap(<Step title={fix} emoji="🔩" onBack={() => setScr("fix")}>
      <div className="flex h-full min-h-0 flex-col gap-3">{head()}
        <div className="shrink-0 rounded-2xl border-4 border-gray-300 bg-white px-4 py-2 text-xl" data-testid="parts-used">{parts.length ? "Parts used: " + parts.map((p) => p.qty + " x " + p.name).join(", ") : "No parts used yet"}</div>
        <div className="min-h-0 flex-1"><TileGrid cols={2}>
          <Tile emoji="🔩" label="Add a part" sub="From the spares list" tone="blue" onClick={() => { setScr("spare"); if (!spares) maintenanceApi<any[]>("/spares").then((l) => setSpares(l.filter((x) => x.active !== false))).catch((e) => { d.say(e.message, true); setScr("parts"); }); }} />
          <Tile emoji="✅" label={parts.length ? "Fixed: close it with these parts" : "Fixed: close it"} sub="The line is told" tone="green" onClick={named(closeIt)} />
        </TileGrid></div></div></Step>);
    if (scr === "spare") return wrap(<Step title="Which part?" emoji="🔩" onBack={() => setScr("parts")}>{!spares ? <Loading /> : <PagedTiles items={spares} perPage={8} cols={4} empty="No spares set up" render={(s: any) => <Tile key={s.id} emoji="🔩" label={s.name} sub={(s.critical ? "critical · " : "") + s.onHand + " in stock"} small tone={s.onHand <= 0 ? "gray" : s.critical ? "amber" : "gray"} disabled={s.onHand <= 0} onClick={() => { setSpare(s); setQty(""); setScr("qty"); }} />} />}</Step>);
    return wrap(<Step title={spare ? spare.name : "How many?"} emoji="🔩" onBack={() => setScr("spare")}>
      <NumPad value={qty} onChange={setQty} okLabel="Add" label="How many used?" hint={spare ? spare.onHand + " in stock" : undefined} max={3} okDisabled={!(Number(qty) >= 1)} onOk={() => { const q = Number(qty); if (spare && q > spare.onHand) { d.say("Only " + spare.onHand + " of " + spare.name + " in stock.", true); return; } setParts([...parts.filter((p) => p.itemId !== spare.id), { itemId: spare.id, name: spare.name, qty: q }]); setScr("parts"); }} /></Step>);
  }

  // ---- report a breakdown: the machine (scan or line then machine), then what is wrong
  if (scr === "repHow") return wrap(<Step title="Which machine?" emoji="⚠️" onBack={() => setScr("home")}><TileGrid cols={2}>
    <Tile emoji="📷" label="Scan the machine" sub="Its QR or asset label" tone="blue" onClick={() => setScr("repScan")} />
    <Tile emoji="🧵" label="Pick the line" sub="Then the machine" tone="gray" onClick={() => setScr("repLine")} /></TileGrid></Step>);
  if (scr === "repScan") return wrap(<Step title="Scan the machine" emoji="📷" onBack={() => setScr("repHow")}><ScanPanel prompt="Scan the machine label" emoji="🏷️" onScan={async (c) => { try { const m = await findMachine(c); if (m) { setMachine(m); setScr("repWhy"); } else d.say("No machine found for " + c, true); } catch (e: any) { d.say(e.message, true); } }} /></Step>);
  if (scr === "repLine") return wrap(<Step title="Which line?" emoji="🧵" onBack={() => setScr("repHow")}><PagedTiles items={lk.lines} perPage={9} empty="No lines set up" render={(l: any) => <Tile key={l.id} emoji="🧵" label={l.name} small tone="gray" onClick={() => pickLine(l.id)} />} /></Step>);
  if (scr === "repMachine") return wrap(<Step title="Which machine?" emoji="🪡" onBack={() => setScr("repLine")}>{!lineMachines ? <Loading /> : <PagedTiles items={lineMachines} perPage={9} empty="No machines on this line" render={(m: any) => <Tile key={m.id} emoji="🪡" label={m.assetNo} sub={m.typeName} small tone="gray" onClick={() => { setMachine(m); setScr("repWhy"); }} />} />}</Step>);
  if (scr === "repWhy" && machine) return wrap(<Step title={machine.assetNo + ": what is wrong?"} emoji="🔧" onBack={() => setScr(found ? "found" : "repHow")}><PagedTiles items={lk.reasons} perPage={9} render={(r: any) => <Tile key={r.id} emoji={emojiFor(r.name)} label={r.name} small tone="red" onClick={() => report(r.id, r.code === "OTHER")} />} /></Step>);

  // ---- the service due list: today and overdue
  if (scr === "service") return wrap(<Step title="Service due" emoji="📅" onBack={() => setScr("home")}><PagedTiles items={due} perPage={6} empty="✅ Nothing is due today" render={(x: any) => <Tile key={x.machineId + "-" + x.scheduleId} emoji="📅" label={x.assetNo} sub={x.service + " · " + (x.daysOverdue > 0 ? x.daysOverdue + " day" + (x.daysOverdue === 1 ? "" : "s") + " overdue" : "due today")} small tone={x.daysOverdue > 0 ? "red" : "amber"} onClick={() => { setSvc(x); setScr("svc"); }} />} /></Step>);
  if (scr === "svc" && svc) { const items: string[] = svc.checklist || []; return wrap(<Step title={svc.assetNo + " · " + svc.service} emoji="📅" onBack={() => setScr("service")}>
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="shrink-0 rounded-2xl border-4 border-gray-300 bg-white p-3 text-xl"><b>{svc.typeName}</b> · {svc.lineName} · last done {svc.lastDone || "never"}{items.length ? <div className="mt-1 text-base text-gray-600">{items.slice(0, 6).join(" · ") + (items.length > 6 ? " · and " + (items.length - 6) + " more" : "")}</div> : null}</div>
      <div className="min-h-0 flex-1"><TileGrid cols={2}><Tile emoji="✅" label="Done, all OK" tone="green" onClick={named(() => recordService(null))} /><Tile emoji="⚠️" label="Done, something was not OK" tone="amber" onClick={named(() => setScr("svcFail"))} /></TileGrid></div></div></Step>); }
  if (scr === "svcFail" && svc) return wrap(<Step title="What was not OK?" emoji="⚠️" onBack={() => setScr("svc")}><PagedTiles items={(svc.checklist && svc.checklist.length ? svc.checklist : ["Something else"]) as string[]} perPage={8} cols={2} render={(i: string) => <Tile key={i} emoji="⚠️" label={i} small tone="amber" onClick={() => recordService(i)} />} /></Step>);

  // ---- find a machine
  if (scr === "find") return wrap(<Step title="Find a machine" emoji="🔎" onBack={() => setScr("home")}><ScanPanel prompt="Scan the machine label" emoji="🏷️" onScan={async (c) => { try { const m = await findMachine(c); if (!m) { d.say("No machine found for " + c, true); return; } setFound(m.breakdownList ? m : await maintenanceApi<any>("/machines/" + encodeURIComponent(m.id))); setScr("found"); } catch (e: any) { d.say(e.message, true); } }} /></Step>);
  if (scr === "found" && found) {
    const openOnes = (found.breakdownList || []).filter((b: any) => b.status === "open"); const mine = rows.find((b) => openOnes.some((o: any) => o.id === b.id));
    return wrap(<Step title={found.assetNo} emoji="🔎" onBack={() => { setFound(null); setScr("find"); }}>
      <div className="flex h-full min-h-0 flex-col gap-3">
        <div className="shrink-0 rounded-2xl border-4 border-gray-300 bg-white p-4 text-2xl" data-testid="machine-card"><b>{found.typeName}</b> · {found.lineName || "not on a line"}
          <div className="text-xl text-gray-700">{STATUS_WORD[found.status] || found.status} · last service {found.lastService || "never"} · {found.breakdowns} breakdown{found.breakdowns === 1 ? "" : "s"} in all</div>
          <div className={"text-xl font-semibold " + (openOnes.length ? "text-red-700" : "text-green-800")}>{openOnes.length ? openOnes.length + " open: " + openOnes.map((o: any) => o.reason).join(", ") : "No open breakdowns"}</div></div>
        <div className="min-h-0 flex-1"><TileGrid cols={2}>
          <Tile emoji="🔧" label="Fix the open breakdown" tone="green" disabled={!mine} onClick={() => mine && openFix(mine)} />
          <Tile emoji="⚠️" label="Report a breakdown" tone="amber" onClick={() => { setMachine(found); setScr("repWhy"); }} /></TileGrid></div></div></Step>);
  }
  return wrap(<Loading />);
}
