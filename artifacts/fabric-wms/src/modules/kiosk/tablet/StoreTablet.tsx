import { useEffect, useState } from "react";
import { cuttingApi } from "@/lib/erpApi";
import { rollIdFromScan } from "@/lib/code128";
import { RollLabelsDialog } from "@/components/roll-labels-dialog";
import { useLang } from "@/lib/i18n";
import { UnexpectedFlow } from "@/modules/kiosk/tablet/StoreUnexpected";
import { NewJobFlow } from "@/modules/kiosk/tablet/StoreIssue";
import { ReceiveFlow, MoveFlow, StockTakeFlow, ApprovalStep, expectedOnly, type IssueApproval } from "@/modules/kiosk/tablet/StoreFlows";
import { ReturnFlow, LabelsFlow, DueFlow } from "@/modules/kiosk/tablet/StoreExtra";
import { Tile, TileGrid, PagedTiles, ScanPanel, Step } from "@/modules/kiosk/tablet/ui";
import { Pic } from "@/modules/kiosk/tablet/pic";
import { type TabletProps as Props, Loading, needName, useDone } from "@/modules/kiosk/tablet/common";

// Issue fabric to a cut sheet by scanning each roll, or look up a roll. Anything that needs a manager's say-so (mixed shades, extra fabric) is refused with the reason and left for the supervisor.
export function StoreTablet({ who, setHomeHandler }: Props) {
  const [mode, setMode] = useState<"home" | "issue" | "newjob" | "pick" | "scan" | "lookup" | "receive" | "unexpected" | "move" | "stock" | "approve" | "return" | "labels" | "due">("home"); const [sheets, setSheets] = useState<any[]>([]); const [job, setJob] = useState<any>(null); const [lineNo, setLineNo] = useState(0);
  const [picked, setPicked] = useState<Record<number, any[]>>({}); const [roll, setRoll] = useState<any>(null); const [rollMsg, setRollMsg] = useState(""); const [pre, setPre] = useState<any>(null); const [due, setDue] = useState(0); const d = useDone(); const { t } = useLang(); const [labelRoll, setLabelRoll] = useState<any>(null);
  useEffect(() => { setHomeHandler(mode === "home" ? null : () => { setMode("home"); setJob(null); setRoll(null); setPre(null); setPicked({}); setLineNo(0); }); return () => setHomeHandler(null); }, [mode]);
  useEffect(() => { if (mode === "pick") cuttingApi<any[]>("/sheets").then((l) => setSheets(l.filter((x) => x.status === "DRAFT"))).catch((e) => d.say(e.message, true)); }, [mode]);
  useEffect(() => { if (mode === "home") fetch("/api/deliveries").then((r) => r.json()).then((l) => setDue(expectedOnly(l).length)).catch(() => setDue(0)); }, [mode]);
  const lookup = async (raw: string) => { const id = rollIdFromScan(raw) || raw; try { const r = await fetch("/api/rolls/" + encodeURIComponent(id)); if (!r.ok) throw new Error("No roll " + id); return await r.json(); } catch (e: any) { d.say(e.message, true); return null; } };
  const short = typeof window !== "undefined" && window.innerHeight < 700; const goHome = () => { setMode("home"); setPre(null); setRoll(null); };
  const home = (
    <TileGrid cols={4}>
      <Tile emoji="📥" label="Receive delivery" sub="Count, check, sign" tone="green" small={short} onClick={() => setMode("receive")} />
      <Tile emoji="📤" label="Issue fabric" sub="To a cut sheet" tone="green" small={short} onClick={() => setMode("issue")} />
      <Tile emoji="↩" label="Return a roll" sub="Back, flaw, shade, remnant" tone="amber" small={short} onClick={() => setMode("return")} />
      <Tile emoji="📅" label="Deliveries due" sub="What is expected" tone="gray" badge={due} small={short} onClick={() => setMode("due")} />
      <Tile emoji="🔀" label="Move a roll" sub="Scan, then the bin" tone="blue" small={short} onClick={() => setMode("move")} />
      <Tile emoji="🧮" label="Stock take" sub="Count a roll" tone="blue" small={short} onClick={() => setMode("stock")} />
      <Tile emoji="🔎" label="What roll is this?" sub="Scan it and see" tone="gray" small={short} onClick={() => setMode("lookup")} />
      <Tile emoji="🖨" label="Print labels" sub="Rolls and bins" tone="gray" small={short} onClick={() => setMode("labels")} />
    </TileGrid>
  );
  if (mode === "home") return <>{home}{d.el}</>;
  if (mode === "return") return <><ReturnFlow who={who} say={d.say} onExit={goHome} initial={pre} />{d.el}</>;
  if (mode === "labels") return <><LabelsFlow say={d.say} onExit={goHome} />{d.el}</>;
  if (mode === "due") return <><DueFlow who={who} say={d.say} onExit={goHome} />{d.el}</>;
  if (mode === "receive") return <><ReceiveFlow who={who} say={d.say} onExit={goHome} onUnexpected={() => setMode("unexpected")} />{d.el}</>;
  if (mode === "unexpected") return <><UnexpectedFlow who={who} say={d.say} onExit={goHome} />{d.el}</>;
  if (mode === "move") return <><MoveFlow who={who} say={d.say} onExit={goHome} initial={pre} />{d.el}</>;
  if (mode === "stock") return <><StockTakeFlow who={who} say={d.say} onExit={goHome} initial={pre} />{d.el}</>;
  if (mode === "lookup") return <>{<Step title="Scan a roll" emoji="🔎" onBack={() => { setMode("home"); setRoll(null); }}>
    {roll ? <div className="flex h-full flex-col gap-3"><div className="rounded-3xl border-4 border-gray-300 bg-white p-5 text-3xl leading-snug" data-testid="roll-card"><b>{roll.rollId}</b><br />{roll.type} · {roll.colour}<br />{roll.remain} m left of {roll.len} m<br /><span className="inline-flex items-center gap-2"><Pic e="📍" className="h-7 w-7" />{roll.storageLoc || roll.loc}</span>{roll.status && roll.status !== "ok" ? <><br /><span className="inline-flex items-center gap-2"><Pic e="⚠️" className="h-7 w-7" />{roll.status}</span></> : null}</div><div className="min-h-0 flex-1"><TileGrid cols={5}>
          <Tile emoji="↩" label="Return" tone="amber" small onClick={() => { setPre(roll); setMode("return"); }} />
          <Tile emoji="🔀" label="Move" tone="blue" small onClick={() => { setPre(roll); setMode("move"); }} />
          <Tile emoji="🧮" label="Count" tone="blue" small onClick={() => { setPre(roll); setMode("stock"); }} />
          <Tile emoji="🏷" label="Print label" tone="green" small onClick={() => { setLabelRoll(roll); }} />
          <Tile emoji="🔎" label="Scan another" tone="gray" small onClick={() => setRoll(null)} />
        </TileGrid></div></div>
      : <ScanPanel emoji="🧵" prompt="Scan the roll" onScan={async (c) => { const r = await lookup(c); if (r) setRoll(r); }} />}</Step>}{labelRoll && <RollLabelsDialog rolls={[labelRoll]} title={labelRoll.rollId + " label"} onClose={() => setLabelRoll(null)} />}{d.el}</>;
  if (mode === "issue") return <><Step title="Issue fabric" emoji="📤" onBack={() => setMode("home")}>
    <TileGrid cols={2}>
      <Tile emoji="🧾" label="A cut sheet already made" sub="Pick it, then scan the rolls" tone="green" onClick={() => setMode("pick")} />
      <Tile emoji="📋" label="Make a cut sheet" sub="From an order, then scan the rolls" tone="blue" onClick={() => setMode("newjob")} />
    </TileGrid></Step>{d.el}</>;
  if (mode === "newjob") return <><NewJobFlow who={who} say={d.say} onExit={() => setMode("issue")} onCreated={(j) => { setJob(j); setLineNo(0); setPicked({}); setMode("scan"); }} />{d.el}</>;
  if (mode === "pick") return <>{<Step title="Which cut sheet?" emoji="📤" onBack={() => setMode("issue")}>
    <PagedTiles items={sheets} perPage={6} empty="No cut sheets waiting for fabric" render={(s) => <Tile key={s.id} emoji="🧾" label={s.jobNo} sub={[s.orderNo, s.style, s.customer].filter(Boolean).join(" · ")} small tone="gray" onClick={async () => { try { const j = await (await fetch("/api/jobs/" + s.id)).json(); setJob(j); setLineNo(0); setPicked({}); setMode("scan"); } catch (e: any) { d.say(e.message, true); } }} />} />
  </Step>}{d.el}</>;
  // scanning rolls for each fabric line of the sheet
  const line = job.lines[lineNo]; const got = picked[lineNo] || []; const metres = Math.round(got.reduce((a, r) => a + Number(r.remain), 0) * 10) / 10; const enough = metres >= Number(line.requiredMetres) - 0.005; const last = lineNo === job.lines.length - 1;
  const allPicked = job.lines.flatMap((_: any, i: number) => picked[i] || []);
  const mixed = job.lines.some((_: any, i: number) => new Set((picked[i] || []).map((r: any) => String(r.colour || "") + "||" + String(r.shade || ""))).size > 1);
  const excess = Math.round((allPicked.reduce((a: number, r: any) => a + Number(r.remain), 0) - job.lines.reduce((a: number, l: any) => a + Number(l.requiredMetres), 0)) * 10) / 10;
  const needsApproval = mixed || excess > 0.5;
  const issue = async (appr?: IssueApproval) => {
    if (!who) { d.say(needName, true); return; }
    try { await fetch("/api/jobs/" + job.id + "/issue", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operator: who, lines: job.lines.map((_: any, i: number) => ({ lineIndex: i, rollIds: (picked[i] || []).map((r) => String(r.id)) })), ...(appr || {}) }) }).then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Could not issue"); });
      d.say(job.jobNo + ": fabric issued"); setMode("home"); setJob(null); setPicked({}); } catch (e: any) { d.say(e.message + " Ask the supervisor.", true); }
  };
  if (mode === "approve") return <><ApprovalStep mixed={mixed} excess={excess} onBack={() => setMode("scan")} onConfirm={(a) => issue(a)} />{d.el}</>;
  return <>{<Step title={job.jobNo + " · " + line.role + " " + (job.lines.length > 1 ? "(" + (lineNo + 1) + " of " + job.lines.length + ")" : "")} emoji="📤" onBack={() => (lineNo > 0 ? setLineNo(lineNo - 1) : setMode("pick"))}>
    <div className="grid h-full min-h-0 grid-cols-[2fr_1fr] gap-3">
      <ScanPanel emoji="🧵" continuous status={rollMsg} prompt={"Scan each roll of " + line.type} onScan={async (c) => {
        const r = await lookup(c); if (!r) { setRollMsg("No roll for that code"); return; }
        if (r.type !== line.type) { const m = r.rollId + " is " + r.type + ". This needs " + line.type + "."; setRollMsg(m); d.say(m, true); return; }
        if (!(r.remain > 0)) { setRollMsg(r.rollId + " is empty"); d.say(r.rollId + " is empty.", true); return; }
        if (Object.values(picked).flat().some((x: any) => x.id === r.id)) { setRollMsg(r.rollId + " is already scanned"); return; }
        setPicked((pk) => ({ ...pk, [lineNo]: [...(pk[lineNo] || []), r] })); setRollMsg(r.rollId + " added (" + r.remain + " m)");
      }} />
      <div className="flex min-h-0 flex-col gap-3">
        <div className="shrink-0 rounded-2xl border-4 border-gray-300 bg-white p-4 text-center"><div className="text-lg text-gray-600">{t("Fabric scanned")}</div><div className="text-5xl font-semibold tabular-nums" data-testid="metres-scanned">{metres} m</div><div className="text-lg text-gray-600">{t("needs " + line.requiredMetres + " m")}</div><div className="mt-1 text-lg">{t(got.length + " roll" + (got.length === 1 ? "" : "s"))}</div></div>
        <div className="min-h-0 flex-1"><TileGrid cols={1}><Tile emoji="↩️" label="Take last roll off" tone="gray" small disabled={!got.length} onClick={() => setPicked({ ...picked, [lineNo]: got.slice(0, -1) })} />
          {last ? <Tile emoji="✅" label={needsApproval ? "Ask the manager" : "Issue the fabric"} tone="green" disabled={!enough} onClick={() => (needsApproval ? setMode("approve") : issue())} /> : <Tile emoji="➡️" label="Next fabric" tone="green" disabled={!enough} onClick={() => setLineNo(lineNo + 1)} />}</TileGrid></div>
      </div>
    </div></Step>}{d.el}</>;
}
