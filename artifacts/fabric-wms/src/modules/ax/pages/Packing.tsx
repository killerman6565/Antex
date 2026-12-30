import { AntexLogo } from "../brand/logo";
import { useEffect, useRef, useState } from "react";
import { PageHead, Notice, useLoad, inputCls } from "@/components/erp";
import { axApi, send, useLookups, DeptButtons, fmtM, fmtNum, fmtQty, dueDay, saDayOf, todaySA } from "../shared";
import { printUnitLabels, asLabelSize, weightText, labelsToZpl, downloadZpl, copyZpl, getPrintMode, setPrintMode, printRunLabel, parseRunLabel, type LabelUnit, type PrintMode } from "../labels";
import { Advanced, useMode } from "../mode";
import { Dialog, NumPad } from "../packing/ui";
import type { Unit, Packaging } from "../types";

type Ready = { lineId: number; orderId: number; orderNo: string; customer: string; due: string | null; stockOrder: boolean; productCode: string; productName: string; dept: string; orderedM: number; pieceLenCm: number | null; madeM: number; packedM: number; units: number; rejectedM: number; availableM: number; pieceWeightGpm: number | null; packaging: string | null };
type Calc = { targetGrossG?: number; toleranceG: number; check?: { status: "ok" | "low" | "high" | "none"; lowG: number; highG: number; diffG: number } };
type Ask = { message: string; flags: Record<string, boolean> };
type Reason = { kind: string; dept: string; name: string };

const big = "h-14 rounded-lg px-4 text-lg font-semibold disabled:opacity-50";
const primary = big + " bg-primary text-primary-foreground hover:opacity-90";
const row = "flex min-h-[52px] items-center gap-3 rounded-xl border border-gray-300 bg-white px-3 py-1";
const lab = "w-28 shrink-0 text-sm text-gray-600";
const plain = big + " border-2 border-gray-300 bg-white text-gray-800 hover:bg-gray-50";

export default function Packing(_p: any) {
  const { lookups } = useLookups();
  const size = asLabelSize(lookups?.settings.labelSize);
  const [mode, setMode] = useState<"pieces" | "box">("pieces");
  const [auto, setAuto] = useState(() => { try { return localStorage.getItem("ax.autoPrint") !== "0"; } catch { return true; } });
  const setAutoSaved = (v: boolean) => { setAuto(v); try { localStorage.setItem("ax.autoPrint", v ? "1" : "0"); } catch { /* ignore */ } };
  // a pop-up blocker can stop a print that starts without a tap, so say so and leave the Print button
  const [printMsg, setPrintMsg] = useState("");
  const [last, setLast] = useState<LabelUnit[]>([]); const [pm, setPm] = useState<PrintMode>(getPrintMode()); const [zMsg, setZMsg] = useState("");
  const print = (u: LabelUnit[]) => { setLast(u); setPrintMsg(printUnitLabels(u, size) ? "" : "The labels did not print (a pop-up was blocked or the sticker size was not confirmed). Press Print labels."); };

  return (
    <div>
      <PageHead title="Packing" sub={"Labels print at " + size.replace("x", " x ") + " mm."}>
        <label className="flex min-h-[44px] pointer-coarse:min-h-12 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={auto} onChange={(e) => setAutoSaved(e.target.checked)} />Print labels straight after packing</label>
      </PageHead>
      <div className="mb-4 grid grid-cols-2 gap-2 sm:max-w-md" role="group" aria-label="What are you packing">
        <button type="button" aria-pressed={mode === "pieces"} className={mode === "pieces" ? primary : plain} onClick={() => setMode("pieces")}>Pack pieces</button>
        <button type="button" aria-pressed={mode === "box"} className={mode === "box" ? primary : plain} onClick={() => setMode("box")}>Pack a box</button>
      </div>
      <Notice>{printMsg}</Notice>
      <Advanced>
        <div className="mb-4 rounded-lg border-2 border-gray-200 bg-white p-3">
          <div className="mb-1 text-sm font-medium text-gray-600">How labels print on this device</div>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Print method">
            {([["browser", "Browser print"], ["zpl", "Zebra ZPL"]] as [PrintMode, string][]).map(([k, n]) => <button key={k} type="button" aria-pressed={pm === k} className={(pm === k ? primary : plain) + " h-11 text-base"} onClick={() => { setPm(k); setPrintMode(k); }}>{n}</button>)}
            <button type="button" className={plain + " h-11 text-base"} disabled={!last.length} onClick={() => downloadZpl(labelsToZpl(last, size), "labels-" + last[0].label + ".zpl")}>Download .zpl</button>
            <button type="button" className={plain + " h-11 text-base"} disabled={!last.length} onClick={async () => setZMsg((await copyZpl(labelsToZpl(last, size))) ? "ZPL copied." : "Copy did not work: use Download .zpl.")}>Copy ZPL</button>
          </div>
          <p className="mt-1 text-xs text-gray-600">{pm === "zpl" ? "Printing now saves a .zpl file and copies it. Send it to a Zebra ZD230 with Zebra Browser Print or a shared printer." : "Printing opens the browser print window at the exact label size."} {zMsg}</p>
        </div>
      </Advanced>
      {mode === "pieces" ? <PiecePacking packaging={lookups?.packaging || []} reasons={lookups?.reasons || []} depts={lookups?.departments || []} auto={auto} print={print} /> : <BoxPacking packaging={(lookups?.packaging || []).filter((p) => p.canHold)} auto={auto} print={print} />}
      <PrintAgain print={print} last={last} />
    </div>
  );
}

// ---------------------------------------------------------------- print again
/** The last labels packed, to print again when the printer jammed or dropped off the network. */
function PrintAgain({ print, last }: { print: (u: LabelUnit[]) => void; last: LabelUnit[] }) {
  const [open, setOpen] = useState(false); const [rows, setRows] = useState<Unit[] | null>(null); const [err, setErr] = useState("");
  useEffect(() => { if (open) axApi<Unit[]>("/units?top=0&limit=12").then((r) => { setRows(r); setErr(""); }).catch((e) => setErr(e.message || "No connection.")); }, [open, last]);
  const again = async (u: Unit) => {
    try { print(u.kind === "box" ? [{ ...u, children: (await axApi<{ children: Unit[] }>("/units/scan/" + encodeURIComponent(u.label))).children } as LabelUnit] : [u as LabelUnit]); }
    catch (e: any) { setErr(e.message || "Could not print."); }
  };
  return (
    <div className="mt-4 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
      <button type="button" className="flex min-h-[44px] w-full items-center justify-between text-left font-semibold pointer-coarse:min-h-12" aria-expanded={open} onClick={() => setOpen(!open)}><span>Print a label again</span><span aria-hidden>{open ? "▲" : "▼"}</span></button>
      {open && <>
        <Notice>{err}</Notice>
        {rows && !rows.length ? <p className="text-sm text-gray-500">Nothing packed yet.</p> : null}
        <ul className="divide-y divide-gray-100">{(rows || []).map((u) => <li key={u.id} className="flex items-center justify-between gap-2 py-1.5 text-sm"><span className="min-w-0"><b>{u.label}</b> {u.productCode} <span className="text-gray-500">{u.orderNo} &middot; {fmtQty(u.metres, u.pieceLenCm)}</span></span><button type="button" className={plain + " h-11 text-base"} onClick={() => again(u)} aria-label={"Print " + u.label + " again"}>Print</button></li>)}</ul>
      </>}
    </div>
  );
}

// ---------------------------------------------------------------- pieces
type Run = NonNullable<ReturnType<typeof parseRunLabel>>;
const runRead = (r: Run) => "Run label read: " + r.pieceWeightGpm + " g/m, tare " + r.tareG + " g, tolerance +/- " + r.tolerancePct + "%. The weight check is filled in.";
function PiecePacking({ packaging, reasons, depts, auto, print }: { packaging: Packaging[]; reasons: Reason[]; depts: { key: string; name: string; colour: string }[]; auto: boolean; print: (u: LabelUnit[]) => void }) {
  const [dept, setDept] = useState(""); const [q, setQ] = useState(""); const [qd, setQd] = useState("");
  const [allCards, setAllCards] = useState(false); // on a phone the list stops at 20 until "Show more"
  const [sel, setSel] = useState<Ready | null>(null);
  const [run, setRun] = useState<Run | null>(null); const [scan, setScan] = useState(""); const [scanMsg, setScanMsg] = useState("");
  const readRun = async () => {
    const r = parseRunLabel(scan); setScan("");
    if (!r) { setScanMsg("That is not a run label."); return; }
    try {
      const found = (await axApi<{ lines: Ready[] }>("/packing/ready?line=" + r.lineId)).lines[0];
      if (!found) { setScanMsg("Nothing from that run has been made yet, so there is nothing to pack."); return; }
      setScanMsg(""); setRun(r); setSel(found);
    } catch (e: any) { setScanMsg(e.message || "Could not look that up."); }
  };
  useEffect(() => { const t = setTimeout(() => setQd(q), 300); return () => clearTimeout(t); }, [q]);
  const { data, err, reload } = useLoad<{ lines: Ready[] }>(() => axApi("/packing/ready?dept=" + encodeURIComponent(dept) + "&q=" + encodeURIComponent(qd)), [dept, qd]);
  const live = sel ? data?.lines.find((l) => l.lineId === sel.lineId) ?? { ...sel, availableM: 0 } : null;

  if (live) return <PackPanel key={live.lineId} line={live} run={run} packaging={packaging.filter((p) => !p.canHold)} reasons={reasons} auto={auto} print={print} reload={reload} back={() => { setSel(null); setRun(null); }} />;
  return (
    <div>
      <form className="mb-3 flex max-w-xl gap-2" onSubmit={(e) => { e.preventDefault(); void readRun(); }}>
        <label className="sr-only" htmlFor="pk-scan">Scan the run label</label>
        <input id="pk-scan" className={inputCls + " h-12 text-base"} placeholder="Scan the run label" autoFocus={window.matchMedia("(pointer: fine)").matches} autoComplete="off" value={scan} onChange={(e) => setScan(e.target.value)} />
        <button type="submit" className={plain + " h-12 text-base"} disabled={!scan.trim()}>Read</button>
      </form>
      {scanMsg ? <p className="mb-3 text-sm text-amber-800" role="status">{scanMsg}</p> : null}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <DeptButtons value={dept} onChange={setDept} departments={depts} />
        <div className="min-w-[220px] flex-1 sm:max-w-sm"><label className="sr-only" htmlFor="pk-search">Search order, customer or product</label><input id="pk-search" className={inputCls + " h-11 text-base"} placeholder="Search order, customer or product" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <Notice>{err}</Notice>
      {!data && !err ? <p className="text-gray-500">Loading the lines ready to pack...</p> : null}
      {data && !data.lines.length ? <p className="rounded-xl border border-gray-200 bg-white shadow-sm p-4 text-gray-600">Nothing is waiting to be packed{dept || qd ? " with this filter" : ""}. Metres appear here once a machine has made them.</p> : null}
      <ul className={"grid gap-2 md:grid-cols-2 xl:grid-cols-3" + (allCards ? "" : " max-sm:[&>li:nth-child(n+21)]:hidden")}>
        {data?.lines.map((l) => {
          const late = l.due && saDayOf(l.due) < todaySA();
          return (
            <li key={l.lineId} className="min-w-0">
              <button type="button" onClick={() => setSel(l)} className="min-h-[88px] w-full rounded-lg border-2 border-gray-200 bg-white p-3 text-left hover:border-primary focus:border-primary focus:outline-none">
                <div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="truncate text-base font-semibold">{l.customer}</div><div className="break-words text-sm text-gray-600">{l.orderNo} &middot; {l.productCode}</div><div className="truncate text-sm text-gray-500">{l.productName}</div></div>
                  <div className="shrink-0 text-right"><div className="text-2xl font-bold text-primary">{fmtQty(l.availableM, l.pieceLenCm)}</div><div className="text-xs text-gray-500">to pack</div></div></div>
                <div className="mt-1 text-xs text-gray-500">Made {fmtQty(l.madeM, l.pieceLenCm)}, packed {fmtQty(l.packedM, l.pieceLenCm)} of {fmtQty(l.orderedM, l.pieceLenCm)} ordered &middot; <span className={late ? "font-semibold text-red-700" : ""}>{l.due ? (late ? "Late: due " : "Due ") + dueDay(saDayOf(l.due)) : "No due date"}</span></div>
              </button>
            </li>
          );
        })}
      </ul>
      {(data?.lines.length ?? 0) > 20 && <button type="button" className="mt-2 min-h-12 w-full rounded-lg border border-gray-300 bg-white text-sm font-medium text-primary sm:hidden" aria-expanded={allCards} onClick={() => setAllCards(!allCards)}>{allCards ? "Show fewer" : "Show more (" + (data!.lines.length - 20) + " more)"}</button>}
    </div>
  );
}

function PackPanel({ line, run, packaging, reasons, auto, print, reload, back }: { line: Ready; run: Run | null; packaging: Packaging[]; reasons: Reason[]; auto: boolean; print: (u: LabelUnit[]) => void; reload: () => void; back: () => void }) {
  const firstKey = packaging.some((p) => p.key === run?.packaging) ? run!.packaging : packaging.some((p) => p.key === line.packaging) ? (line.packaging as string) : packaging[0]?.key || "";
  const [pkKey, setPkKey] = useState(firstKey);
  const pk = packaging.find((p) => p.key === pkKey);
  const len = line.pieceLenCm || 0; // sold by the piece: the box says pieces, the sums stay in metres
  const startM = (p?: Packaging) => (len ? "" : String(p ? (line.availableM > 0 && line.availableM < p.defaultM ? Math.round(line.availableM * 10) / 10 : p.defaultM) : ""));
  const [metres, setMetres] = useState(() => (run && run.metresPerPiece > 0 && !len ? String(run.metresPerPiece) : startM(packaging.find((p) => p.key === firstKey))));
  const [copies, setCopies] = useState(1); const [gross, setGross] = useState("");
  const [calc, setCalc] = useState<Calc | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [ask, setAsk] = useState<Ask | null>(null);
  const [done, setDone] = useState<Unit[] | null>(null); const [rej, setRej] = useState(false);
  const { lookups } = useLookups();
  const [gpmOv, setGpmOv] = useState<number | null>(run ? run.pieceWeightGpm : null); const [runScan, setRunScan] = useState(""); const [runMsg, setRunMsg] = useState(run ? runRead(run) : "");
  const gpm = gpmOv ?? line.pieceWeightGpm; const m = len ? ((Number(metres) || 0) * len) / 100 : Number(metres) || 0; const total = m * copies;
  const tolRaw: any = lookups?.settings.weightTolerancePct; const tolPct = Number(tolRaw && typeof tolRaw === "object" ? tolRaw.value : tolRaw) || 1.5;
  const readRun = () => {
    const r = parseRunLabel(runScan); setRunScan("");
    if (!r) { setRunMsg("That is not a run label."); return; }
    if (r.lineId !== line.lineId) { setRunMsg("That run label is for " + r.productCode + ", a different line. Pick that line first."); return; }
    setGpmOv(r.pieceWeightGpm); const k = packaging.find((p) => p.key === r.packaging); if (k) setPkKey(k.key); if (r.metresPerPiece > 0) setMetres(String(len ? Math.round((r.metresPerPiece * 100) / len) : r.metresPerPiece));
    setRunMsg(runRead(r));
  };
  const over = total > line.availableM + Math.max(0.5, line.availableM * 0.005);

  useEffect(() => {
    if (!gpm || !pk || m <= 0) { setCalc(null); return; }
    const t = setTimeout(() => { axApi("/packing/calc", send("POST", { metres: m, pieceWeightGpm: gpm, tareG: pk.tareG, grossG: gross ? Number(gross) : undefined })).then(setCalc).catch(() => setCalc(null)); }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m, gpm, pkKey, gross]);

  const doPack = async (flags: Record<string, boolean> = {}, printNow = auto) => {
    setBusy(true); setErr(""); setAsk(null);
    try {
      const r = await axApi<{ units: Unit[] }>("/packing/units", send("POST", { lineId: line.lineId, packaging: pkKey, metres: m, copies, grossG: gross ? Number(gross) : undefined, pieceWeightGpm: gpmOv ?? undefined, ...flags }));
      setDone(r.units); setGross(""); reload();
      if (printNow) print(r.units);
    } catch (e: any) {
      if (e.body?.needsConfirm) setAsk({ message: e.message, flags: { ...flags, ...(e.body.check ? { confirm: true } : { force: true }) } });
      else setErr(e.message || "Could not pack");
    } finally { setBusy(false); }
  };
  const status = calc?.check?.status; const lastPrint = useRef(auto);

  return (
    <div className="mx-auto max-w-5xl">
      <button type="button" className={plain + " mb-3 h-12 text-base"} onClick={back}>&larr; Choose another line</button>
      {done ? (
        <div className="mb-3 rounded-lg border-2 border-green-300 bg-green-50 p-3" role="status">
          <div className="font-semibold text-green-900">Packed {done.length} {done.length === 1 ? "piece" : "pieces"}: {done.map((u) => u.label).join(", ")}</div>
          <div className="mt-2 flex flex-wrap gap-2"><button type="button" className={primary} onClick={() => print(done)}>Print labels</button><button type="button" className={plain} onClick={() => setDone(null)}>Next piece</button></div>
        </div>
      ) : null}
      <Notice>{err}</Notice>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="space-y-2 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
          <div className="flex items-center justify-between gap-2 px-1 pb-1"><span className="rounded-md px-2 py-1" style={{ background: "#2d7d32" }}><AntexLogo height={20} colour="#ffffff" /></span><span className="flex-1 font-semibold" style={{ color: "#1b5e20" }}>Packing</span><span className="text-right text-sm text-gray-600"><b className="text-lg text-primary" aria-live="polite">{fmtQty(line.availableM, line.pieceLenCm)}</b> left to pack</span></div>
          <div className={row}><span className={lab}>Product</span><span className="font-semibold">{line.productCode}<span className="ml-2 text-sm font-normal text-gray-600">{line.customer} &middot; {line.orderNo}</span></span></div>
          <div className={row + " flex-wrap"}><span className={lab}>Packaging</span>
            <div className="flex flex-1 flex-wrap gap-2" role="group" aria-label="Packaging">{packaging.map((p) => <button key={p.key} type="button" aria-pressed={p.key === pkKey} className={"min-h-[44px] pointer-coarse:min-h-12 rounded-lg px-3 text-base font-semibold " + (p.key === pkKey ? "bg-primary text-primary-foreground" : "border-2 border-gray-300 bg-white text-gray-800")} onClick={() => { setPkKey(p.key); setMetres(startM(p)); }}>{p.name}{p.key === pkKey ? ", tare " + fmtNum(p.tareG / 1000, 3) + " kg" : ""}</button>)}</div></div>
          <div className={row}><label className={lab} htmlFor="pk-metres">{len ? "Pieces in each" : "Metres"}</label><input id="pk-metres" inputMode="decimal" className="h-11 w-32 rounded-lg border-2 border-gray-300 px-3 text-right text-xl font-semibold focus:border-primary focus:outline-none" value={metres} onChange={(e) => setMetres(e.target.value.replace(/[^0-9.]/g, ""))} /></div>
          <div className={row}><span className={lab}>{len ? "How many packs" : "Pieces"}</span><div className="flex flex-1 flex-wrap items-center gap-2"><button type="button" aria-label="One fewer piece" className={plain + " h-11 w-12"} onClick={() => setCopies(Math.max(1, copies - 1))}>&minus;</button><div className="w-10 text-center text-xl font-bold" aria-live="polite">{copies}</div><button type="button" aria-label="One more piece" className={plain + " h-11 w-12"} onClick={() => setCopies(Math.min(200, copies + 1))}>+</button><button type="button" className={plain + " h-11 text-base"} onClick={() => setCopies(Math.max(1, Math.min(200, Math.floor(line.availableM / (m || 1)))))}>All left</button><span className="text-sm">packs <b>{fmtM(total, total % 1 ? 1 : 0)}</b></span></div></div>
          <div className={row}><span className={lab}>Piece weight</span><span className="font-semibold">{gpm ? fmtNum(gpm, 1) + " g per metre" + (len ? ", " + fmtNum((gpm * len) / 100, 1) + " g a piece" : "") : "Not set"}</span></div>
          {over ? <div className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">That is more than the {fmtQty(line.availableM, line.pieceLenCm)} made and not yet packed. You will be asked to confirm.</div> : null}
          {!gpm ? <div className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">This product has no weight per metre yet, so the scale check is off. You can still pack by metres.</div> : null}
          {gpm && calc?.targetGrossG ? <div className="rounded-xl bg-green-100 py-3 text-center text-2xl font-bold" style={{ color: "#1b5e20" }} role="status">Target gross weight: {weightText(calc.targetGrossG)}<div className="text-sm font-normal text-green-900">Between {fmtNum(calc.check?.lowG ?? calc.targetGrossG - calc.toleranceG, 0)} and {fmtNum(calc.check?.highG ?? calc.targetGrossG + calc.toleranceG, 0)} g</div></div> : null}
          <div className="rounded-lg border border-gray-200 p-2">
            <label htmlFor="pk-run" className="mb-1 block text-sm font-medium text-gray-600">Scan the run label to fill in the weight check</label>
            <div className="flex gap-2"><input id="pk-run" className={inputCls + " h-12 text-base"} placeholder="Scan the run label" value={runScan} onChange={(e) => setRunScan(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") readRun(); }} /><button type="button" className={plain + " h-12 text-base"} onClick={readRun}>Read</button></div>
            {runMsg ? <p className="mt-1 text-xs text-gray-700" role="status">{runMsg}</p> : null}
            <button type="button" className={plain + " mt-2 h-12 text-base"} disabled={!gpm || !pk || m <= 0} onClick={() => { const ok = printRunLabel({ lineId: line.lineId, productCode: line.productCode, productName: line.productName, customer: line.customer, orderNo: line.orderNo, pieceWeightGpm: gpm!, tareG: pk!.tareG, tolerancePct: tolPct, metresPerPiece: m, packaging: pkKey }, asLabelSize(lookups?.settings.labelSize)); setRunMsg(ok ? "Run label sent to print." : "The run label did not print."); }}>Print run label</button>
          </div>
          <div className={row + " flex-wrap"}><span className={lab}>Weighed</span><span className="flex-1 text-xl font-bold tabular-nums">{gross ? fmtNum(Number(gross) / 1000, 3) + " kg" : "Not weighed"}</span>
            {status === "ok" ? <span className="font-bold text-green-800" role="status">Within tolerance</span> : status === "low" || status === "high" ? <span className="font-bold text-red-700" role="status">Too {status === "low" ? "light" : "heavy"} by {fmtNum(Math.abs(calc!.check!.diffG), 0)} g</span> : null}</div>
          <NumPad label="Gross weight on the scale" unit="g" value={gross} onChange={setGross} />
          {copies > 1 && gross ? <div className="text-xs">This weight is used for every piece in this pack.</div> : null}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={primary + " text-xl"} disabled={busy || m <= 0 || !pkKey} onClick={() => { lastPrint.current = true; void doPack({}, true); }}>{busy ? "Packing..." : "Print box label"}</button>
            <button type="button" className="h-14 rounded-lg border-2 border-sky-600 bg-sky-50 px-4 text-lg font-semibold text-sky-950 disabled:opacity-50" disabled={busy || m <= 0 || !pkKey} onClick={() => { lastPrint.current = false; void doPack({}, false); }}>Scan to stock</button>
          </div>
          <button type="button" className={plain + " w-full"} onClick={() => setRej(true)}>Reject at packing</button>
        </div>
        <div className="self-start">
          <div className="mx-auto aspect-[2/3] w-full max-w-[260px] rounded border border-gray-800 bg-white p-3 text-xs leading-tight" aria-label="Box label preview">
            <div className="flex justify-between"><span>{line.dept}</span><span>{todaySA()}</span></div>
            <div className="mt-2"><AntexLogo height={30} colour="#000000" /></div>
            <div className="mt-1 text-lg font-black">{line.productCode}</div><div className="text-gray-600">{line.productName}</div>
            <div className="mt-3 flex items-baseline gap-2"><span className="font-bold">Qty (m):</span><span className="text-3xl font-black">{fmtNum(m, m % 1 ? 1 : 0)}</span></div>
            <div className="mt-2">Gross weight: <b>{gross ? fmtNum(Number(gross) / 1000, 4) : calc?.targetGrossG ? fmtNum(calc.targetGrossG / 1000, 4) : "-"}</b></div>
            <div className="mt-2 border-t border-gray-300 pt-1">Order <b>{line.orderNo}</b><br />Customer <b>{line.customer}</b><br />P/Wght <b>{gpm ?? "-"}</b> &middot; Tare <b>{pk ? fmtNum(pk.tareG / 1000, 4) : "-"}</b></div>
            <div className="mt-3 h-16 bg-[repeating-linear-gradient(90deg,#111_0_2px,#fff_2px_4px,#111_4px_5px,#fff_5px_8px)]" aria-hidden />
          </div>
          <p className="mt-1 text-center text-xs text-gray-500">Preview of the {asLabelSize(lookups?.settings.labelSize).replace("x", " x ")} mm label</p>
        </div>
      </div>
      {ask ? (
        <Dialog title="Check before packing" onClose={() => setAsk(null)}>
          <p className="mb-4 text-base">{ask.message}</p>
          <div className="grid grid-cols-2 gap-2"><button type="button" className={primary} onClick={() => setAsk(null)}>{ask.flags.confirm ? "Weigh again" : "Go back"}</button><button type="button" className={plain} disabled={busy} onClick={() => doPack(ask.flags, lastPrint.current)}>Pack anyway</button></div>
        </Dialog>
      ) : null}
      {rej ? <RejectDialog line={line} reasons={reasons} onClose={() => setRej(false)} onDone={() => { setRej(false); reload(); }} /> : null}
    </div>
  );
}

function RejectDialog({ line, reasons, onClose, onDone }: { line: Ready; reasons: Reason[]; onClose: () => void; onDone: () => void }) {
  const list = reasons.filter((r) => r.kind === "reject" && (!r.dept || r.dept === line.dept));
  const [by, setBy] = useState<"kg" | "m">(line.pieceWeightGpm ? "m" : "kg"); const [val, setVal] = useState(""); const [reason, setReason] = useState(""); const [rework, setRework] = useState(false); const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [okMsg, setOkMsg] = useState("");
  // the server takes kilograms; metres are turned into kilograms with the piece weight
  const kg = by === "kg" ? Number(val) : (Number(val) * (line.pieceWeightGpm || 0)) / 1000;
  const save = async () => {
    setBusy(true); setErr("");
    try { const r = await axApi<{ metres: number | null }>("/floor/rejects", send("POST", { lineId: line.lineId, kg: Math.round(kg * 1000) / 1000, reason, rework, note, stage: "packing" })); setOkMsg("Saved" + (r.metres ? ": " + fmtM(r.metres, 1) + " rejected." : ".")); setTimeout(onDone, 900); }
    catch (e: any) { setErr(e.message || "Could not save"); } finally { setBusy(false); }
  };
  return (
    <Dialog title="Reject at packing" onClose={onClose}>
      <Notice>{err}</Notice><Notice kind="ok">{okMsg}</Notice>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Measured in">{line.pieceWeightGpm ? <button type="button" aria-pressed={by === "m"} className={by === "m" ? primary : plain} onClick={() => setBy("m")}>Metres</button> : null}<button type="button" aria-pressed={by === "kg"} className={by === "kg" ? primary : plain} onClick={() => setBy("kg")}>Kilograms</button></div>
        <div><label htmlFor="rj-val" className="mb-1 block text-sm font-medium text-gray-600">{by === "m" ? "Metres rejected" : "Weight rejected (kg)"}</label><input id="rj-val" inputMode="decimal" className="h-14 w-full rounded-lg border-2 border-gray-300 px-3 text-right text-2xl focus:border-primary focus:outline-none" value={val} onChange={(e) => setVal(e.target.value.replace(/[^0-9.]/g, ""))} /></div>
        <div><label htmlFor="rj-why" className="mb-1 block text-sm font-medium text-gray-600">Reason</label><select id="rj-why" className="h-14 w-full rounded-lg border-2 border-gray-300 bg-white px-2 text-lg" value={reason} onChange={(e) => setReason(e.target.value)}><option value="">Choose a reason</option>{list.map((r) => <option key={r.name}>{r.name}</option>)}</select></div>
        <label className="flex min-h-[44px] pointer-coarse:min-h-12 items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={rework} onChange={(e) => setRework(e.target.checked)} />It can be reworked</label>
        <div><label htmlFor="rj-note" className="mb-1 block text-sm font-medium text-gray-600">Note (optional)</label><input id="rj-note" className={inputCls + " h-11"} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <div className="grid grid-cols-2 gap-2"><button type="button" className={primary} disabled={busy || !(kg > 0) || !reason} onClick={save}>{busy ? "Saving..." : "Save reject"}</button><button type="button" className={plain} onClick={onClose}>Cancel</button></div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- boxes
function BoxPacking({ packaging, auto, print }: { packaging: Packaging[]; auto: boolean; print: (u: LabelUnit[]) => void }) {
  const [items, setItems] = useState<Unit[]>([]); const [scan, setScan] = useState(""); const [pk, setPk] = useState(packaging[0]?.key || ""); const [gross, setGross] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [made, setMade] = useState<LabelUnit | null>(null); const [boxNo, setBoxNo] = useState(""); const [boxOf, setBoxOf] = useState(""); const adv = useMode().mode === "advanced";
  const [q, setQ] = useState(""); const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!pk && packaging[0]) setPk(packaging[0].key); }, [packaging, pk]);
  const { data: loose, reload } = useLoad<Unit[]>(() => axApi("/units?limit=300&q=" + encodeURIComponent(q)), [q]);
  const add = (u: Unit) => {
    if (u.kind !== "unit" || u.parentId || u.status === "dispatched" || u.status === "void") { setErr(u.label + " cannot go in a box (it is a box, already in a box, despatched or voided)."); return; }
    if (items.some((i) => i.id === u.id)) { setErr(u.label + " is already on the list."); return; }
    setErr(""); setMade(null); setItems((x) => [...x, u]);
  };
  const doScan = async () => {
    const code = scan.trim(); if (!code) return; setScan("");
    try { const r = await axApi<{ type: string; unit?: Unit }>("/units/scan/" + encodeURIComponent(code)); if (r.type === "unit" && r.unit) add(r.unit); else setErr(code + " is not a packed unit."); }
    catch (e: any) { setErr(e.message || "Not found"); }
    input.current?.focus();
  };
  const metres = items.reduce((s, u) => s + u.metres, 0);
  const make = async () => {
    setBusy(true); setErr("");
    try { const r = await axApi<{ box: Unit }>("/packing/box", send("POST", { unitIds: items.map((i) => i.id), packaging: pk, grossG: gross ? Number(gross) : undefined, boxNo: adv && boxNo ? Number(boxNo) : undefined, boxOf: adv && boxOf ? Number(boxOf) : undefined })); const box = { ...r.box, children: items }; setMade(box); setItems([]); setGross(""); reload(); if (auto) print([box]); }
    catch (e: any) { setErr(e.message || "Could not make the box"); } finally { setBusy(false); }
  };
  const free = (loose || []).filter((u) => u.kind === "unit" && !u.parentId && !items.some((i) => i.id === u.id));
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <div className="space-y-3">
        <div className="rounded-lg border-2 border-gray-200 bg-white p-3">
          <label htmlFor="bx-scan" className="mb-1 block text-sm font-medium text-gray-600">Scan or type a piece label</label>
          <div className="flex gap-2"><input id="bx-scan" ref={input} autoFocus className="h-14 min-w-0 flex-1 rounded-lg border-2 border-gray-300 px-3 text-xl focus:border-primary focus:outline-none" placeholder="AX-000123" value={scan} onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void doScan(); }} /><button type="button" className={primary} onClick={() => void doScan()}>Add</button></div>
        </div>
        <div className="rounded-lg border-2 border-gray-200 bg-white p-3">
          <label htmlFor="bx-find" className="mb-1 block text-sm font-medium text-gray-600">Or pick from loose pieces</label>
          <input id="bx-find" className={inputCls + " mb-2 h-11 text-base"} placeholder="Search label, product, customer" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className="max-h-72 space-y-1 overflow-auto">
            {free.map((u) => <li key={u.id}><button type="button" className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded border border-gray-200 px-3 text-left hover:border-primary" onClick={() => add(u)}><span><b>{u.label}</b> &middot; {u.productCode}</span><span className="text-sm text-gray-600">{u.customer} &middot; {fmtM(u.metres)}</span></button></li>)}
            {loose && !free.length ? <li className="text-sm text-gray-500">No loose pieces.</li> : null}
          </ul>
        </div>
      </div>
      <div className="space-y-3 rounded-lg border-2 border-gray-200 bg-white p-3">
        <Notice>{err}</Notice>
        {made ? <div className="rounded-lg border-2 border-green-300 bg-green-50 p-3" role="status"><div className="font-semibold text-green-900">Box {made.label} made: {fmtM(made.metres)}</div><button type="button" className={primary + " mt-2"} onClick={() => print([made])}>Print box label</button></div> : null}
        <div className="flex items-baseline justify-between"><h2 className="text-xl font-display font-semibold">In this box</h2><div className="text-xl font-bold" aria-live="polite">{items.length} {items.length === 1 ? "piece" : "pieces"} &middot; {fmtM(metres)}</div></div>
        {!items.length ? <p className="text-sm text-gray-500">Scan the pieces one by one. They add up here.</p> : null}
        <ul className="max-h-60 space-y-1 overflow-auto">{items.map((u) => <li key={u.id} className="flex min-h-[44px] pointer-coarse:min-h-12 items-center justify-between gap-2 rounded border border-gray-200 px-3"><span><b>{u.label}</b> &middot; {u.productCode} &middot; {fmtM(u.metres)}</span><button type="button" className="rounded border border-gray-300 px-3 py-2 text-sm" aria-label={"Take " + u.label + " out of the box"} onClick={() => setItems(items.filter((i) => i.id !== u.id))}>Remove</button></li>)}</ul>
        {new Set(items.map((i) => i.customer)).size > 1 ? <div className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">These pieces are for more than one customer.</div> : null}
        <div><div className="mb-1 text-sm font-medium text-gray-600">Box type</div><div className="grid grid-cols-2 gap-2" role="group" aria-label="Box type">{packaging.map((p) => <button key={p.key} type="button" aria-pressed={p.key === pk} className={p.key === pk ? primary : plain} onClick={() => setPk(p.key)}>{p.name}</button>)}</div></div>
        <div><label htmlFor="bx-gross" className="mb-1 block text-sm font-medium text-gray-600">Gross weight of the box in grams (optional)</label><input id="bx-gross" inputMode="decimal" className="h-14 w-full rounded-lg border-2 border-gray-300 px-3 text-right text-2xl focus:border-primary focus:outline-none" value={gross} onChange={(e) => setGross(e.target.value.replace(/[^0-9.]/g, ""))} /></div>
        <Advanced><div className="grid grid-cols-2 gap-2"><div><label htmlFor="bx-no" className="mb-1 block text-sm font-medium text-gray-600">Box number (blank = next)</label><input id="bx-no" inputMode="numeric" className="h-14 w-full rounded-lg border-2 border-gray-300 px-3 text-right text-2xl focus:border-primary focus:outline-none" value={boxNo} onChange={(e) => setBoxNo(e.target.value.replace(/[^0-9]/g, ""))} /></div><div><label htmlFor="bx-of" className="mb-1 block text-sm font-medium text-gray-600">Boxes in all</label><input id="bx-of" inputMode="numeric" className="h-14 w-full rounded-lg border-2 border-gray-300 px-3 text-right text-2xl focus:border-primary focus:outline-none" value={boxOf} onChange={(e) => setBoxOf(e.target.value.replace(/[^0-9]/g, ""))} /></div></div></Advanced>
        <button type="button" className={primary + " w-full text-xl"} disabled={busy || !items.length || !pk} onClick={make}>{busy ? "Making the box..." : "Close the box"}</button>
      </div>
    </div>
  );
}
