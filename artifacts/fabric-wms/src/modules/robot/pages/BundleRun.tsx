import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { Camera } from "lucide-react";
import { api } from "../lib/api";
import type { Config } from "../lib/calc";
import { usePermissions } from "@/lib/permissions";
import { CameraDialog } from "@/components/scan-box";
import { parseBundleScan, printBundleRecon, printBundleSummary, printBundleTickets, reconBySize, type Bundle, type BundleRun } from "@/lib/bundlePrint";

// One bundle run: scan bundles on to the line and off it, see what is still to come, and print the tickets, summary and recon.
// A handheld scanner types the ticket's barcode and presses Enter, so the box works with one. A bundle number can also be typed.

const inp = "h-10 w-full rounded border border-gray-300 bg-white px-2 text-base";
const BRAND = "#006600";
const no3 = (n: number) => String(n).padStart(3, "0");
const time = (iso: string) => (iso ? iso.slice(11, 16) : "");
type Mode = "on" | "off";
type Filter = "all" | "todo" | "on" | "off" | "rejects" | "rework";

export default function BundleRunPage() {
  const params = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const { isAdmin } = usePermissions();
  const [run, setRun] = useState<BundleRun | null>(null);
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [mode, setMode] = useState<Mode>("on");
  const [text, setText] = useState("");
  const [sel, setSel] = useState<number | null>(null);
  const [perfects, setPerfects] = useState("");
  const [rejects, setRejects] = useState("");
  const [reworks, setReworks] = useState("");
  const [view, setView] = useState<"lanes" | "grid">("lanes");
  const [sorter, setSorter] = useState("");
  const [examiner, setExaminer] = useState("");
  const [packer, setPacker] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [busy, setBusy] = useState(false);
  const [cam, setCam] = useState(false);
  const busyRef = useRef(false);
  const box = useRef<HTMLInputElement>(null);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [orders, setOrders] = useState<{ orderNo: string; client: string; orderedQuantity: number; cutQuantity: number }[]>([]);
  useEffect(() => {
    api<Config>("/config").then(setCfg).catch(() => undefined);
    fetch("/api/om/orders?scope=recent").then((x) => (x.ok ? x.json() : [])).then((o) => setOrders(Array.isArray(o) ? o : [])).catch(() => undefined);
  }, []);

  const load = () =>
    api<{ run: BundleRun; bundles: Bundle[] }>("/bundles/" + params.id)
      .then((d) => { setRun(d.run); setBundles(d.bundles); })
      .catch((e) => setErr(e.message));
  useEffect(() => { load(); }, [params.id]);

  // A ticket's QR code opens this page with ?b=<bundle number>: pick that bundle, then drop the parameter from the address.
  useEffect(() => {
    if (!bundles.length) return;
    const b = Number(new URLSearchParams(window.location.search).get("b"));
    if (b && bundles.some((x) => x.no === b)) {
      setSel(b);
      try { window.history.replaceState(null, "", window.location.pathname); } catch { /* ignore */ }
    }
  }, [bundles.length]);

  const current = sel === null ? null : bundles.find((b) => b.no === sel) || null;
  useEffect(() => {
    // A newly picked bundle starts the off-line form from what is on record for it
    if (current) {
      setPerfects(current.offLine ? String(current.perfects) : "");
      setRejects(current.offLine ? String(current.rejects) : "");
      setReworks(current.offLine ? String(current.reworks || 0) : "");
      setSorter(current.sorter);
      setExaminer(current.examiner);
      setPacker(current.packer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);

  const post = async (no: number, event: "on" | "off" | "undo", extra: Record<string, unknown> = {}) => {
    setErr("");
    setMsg("");
    setBusy(true);
    try {
      const r = await api<{ already?: boolean; skippedOnLine?: boolean }>("/bundles/" + params.id + "/scan", { method: "POST", body: JSON.stringify({ no, event, ...extra }) });
      await load();
      if (event === "on") setMsg(r.already ? "Bundle " + no3(no) + " was already on the line." : "Bundle " + no3(no) + " is on the line.");
      else if (event === "off") setMsg("Bundle " + no3(no) + " is off the line." + (r.skippedOnLine ? " It had not been scanned on, so it is marked on the line now too." : ""));
      else setMsg("Took back the last step for bundle " + no3(no) + ".");
      return true;
    } catch (e: any) {
      setErr(e.message);
      return false;
    } finally {
      setBusy(false);
      box.current?.focus();
    }
  };

  // One code, from the typing box, a handheld scanner or the camera. The camera stays open for a pile of bundles going on to the line, and
  // closes when a bundle is picked to come off the line (the perfects and rejects are typed after).
  const handleCode = async (raw: string, fromCamera: boolean) => {
    if (busyRef.current || !run) return;
    const s = parseBundleScan(raw);
    if (!s) {
      setErr(fromCamera ? "That is not a bundle ticket." : "Type or scan a bundle number.");
      setMsg("");
      return;
    }
    if (s.runId !== null && s.runId !== run.id) {
      setErr("That ticket is from run R" + s.runId + ", not " + run.code + ".");
      setMsg("");
      return;
    }
    if (!bundles.some((b) => b.no === s.no)) {
      setErr("Bundle " + no3(s.no) + " is not in this run.");
      setMsg("");
      return;
    }
    busyRef.current = true;
    try {
      if (mode === "on") {
        setSel(s.no);
        await post(s.no, "on");
      } else {
        setSel(s.no);
        setErr("");
        setMsg("Bundle " + no3(s.no) + " picked. Enter the perfects and rejects below and press Off line.");
        if (fromCamera) setCam(false);
      }
    } finally {
      busyRef.current = false;
    }
  };
  const submitScan = () => {
    const raw = text;
    setText("");
    if (raw.trim()) handleCode(raw, false);
  };

  const saveOff = async () => {
    if (!current) return;
    const ok = await post(current.no, "off", { perfects: perfects === "" ? undefined : perfects, rejects: rejects === "" ? undefined : rejects, reworks: reworks === "" ? undefined : reworks, sorter, examiner, packer });
    if (ok) setSel(null);
  };

  const recon = useMemo(() => (run ? reconBySize(run, bundles) : null), [run, bundles]);
  const shown = bundles.filter((b) => {
    if (filter === "todo") return !b.onLine;
    if (filter === "on") return !!b.onLine && !b.offLine;
    if (filter === "off") return !!b.offLine;
    if (filter === "rejects") return b.rejects > 0;
    if (filter === "rework") return (b.reworks || 0) > 0;
    return true;
  });
  const status = (b: Bundle) => (b.offLine ? "off" : b.onLine ? "on" : "todo");
  const pill = { todo: "bg-gray-100 text-gray-600", on: "bg-amber-100 text-amber-900", off: "bg-green-100 text-green-800" } as const;
  const label = { todo: "Not started", on: "On line", off: "Off line" } as const;

  const print = (fn: (r: BundleRun, b: Bundle[]) => boolean) => {
    if (run && !fn(run, bundles)) setErr("Allow pop-ups to print.");
  };
  const setLine = async (lineId: string) => {
    if (!run) return;
    try {
      await api("/bundles/" + run.id + "/link", { method: "PUT", body: JSON.stringify({ lineId }) });
      await load();
    } catch (e: any) {
      setErr(e.message);
    }
  };
  const remove = async () => {
    if (!run || !window.confirm("Delete run " + run.code + " and all its bundles? This cannot be undone.")) return;
    try {
      await api("/bundles/" + run.id, { method: "DELETE" });
      setLocation("/bundles");
    } catch (e: any) {
      setErr(e.message);
    }
  };

  if (!run) return <div className="p-6 text-sm text-gray-500">{err || "Loading..."}</div>;
  const t = recon!.total;

  return (
    <div className="max-w-5xl p-4 md:p-6">
      <div className="mb-1 text-sm"><Link href="/bundles" className="underline" style={{ color: BRAND }}>All bundle runs</Link></div>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{run.style} <span className="text-base font-normal text-gray-500">{run.code}</span></h1>
          <div className="text-sm text-gray-600">{[run.customer, run.colour, run.cutSheet ? "cut sheet " + run.cutSheet : "", run.orderNo ? "order " + run.orderNo : ""].filter(Boolean).join(" · ")} · {t.cut.toLocaleString("en-ZA")} units in {bundles.length} bundles of up to {run.bundleSize}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50" onClick={() => print(printBundleTickets)}>Print tickets</button>
          <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50" onClick={() => print(printBundleSummary)}>Print summary</button>
          <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm hover:bg-gray-50" onClick={() => print(printBundleRecon)}>Print recon</button>
          {isAdmin && <button className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm text-red-700 hover:bg-red-50" onClick={remove}>Delete run</button>}
        </div>
      </div>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {msg && <div className="mb-3 rounded border border-green-300 bg-green-50 p-2 text-sm text-green-800">{msg}</div>}

      {/* Where it runs and what the order says: ties the run to the line (End of shift and the hourly scores read it) and checks the order's cut quantity */}
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded border border-gray-200 bg-white p-3 text-sm">
        <label className="flex items-center gap-2 text-xs text-gray-600">Line
          <select className="h-9 rounded border border-gray-300 bg-white px-2 text-sm" value={run.lineId || ""} onChange={(e) => setLine(e.target.value)}>
            <option value="">Not tied to a line</option>
            {(cfg ? cfg.lines : []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        {!run.lineId && <span className="text-xs text-amber-800">Tie the run to a line and what comes off it shows on that line's End of shift and hourly scores.</span>}
        {(() => {
          const o = run.orderNo ? orders.find((x) => x.orderNo === run.orderNo) : undefined;
          if (!o) return run.orderNo ? <span className="text-xs text-gray-500">Order {run.orderNo} is not in the order list.</span> : null;
          const cut = o.cutQuantity || 0;
          const differs = cut > 0 && cut !== t.cut;
          return (
            <span className={"text-xs " + (differs ? "text-amber-800" : "text-gray-600")}>
              Order {o.orderNo}: {o.orderedQuantity.toLocaleString("en-ZA")} ordered, {cut.toLocaleString("en-ZA")} cut. This run has {t.cut.toLocaleString("en-ZA")} units{differs ? ", " + Math.abs(cut - t.cut).toLocaleString("en-ZA") + (t.cut > cut ? " more" : " fewer") + " than the order says was cut. Check the sizes." : "."}
            </span>
          );
        })()}
      </div>

      <RunProgress bundles={bundles} />

      {/* Scanning */}
      <div className="mb-4 rounded border border-gray-200 bg-white p-4">
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <div className="text-sm font-semibold">Scan a bundle</div>
          <div className="inline-flex overflow-hidden rounded border border-gray-300 text-sm" role="tablist" aria-label="Scan mode">
            {(["on", "off"] as const).map((m) => (
              <button key={m} role="tab" aria-selected={mode === m} className={"px-3 py-1.5 " + (mode === m ? "text-white" : "bg-white text-gray-700 hover:bg-gray-50")} style={mode === m ? { background: BRAND } : undefined} onClick={() => { setMode(m); box.current?.focus(); }}>
                {m === "on" ? "On line" : "Off line"}
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-2">
          <input ref={box} autoFocus className={inp + " font-mono"} value={text} placeholder={"Scan the ticket or type the bundle number, then Enter"} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitScan(); } }} data-testid="input-bundle-scan" />
          <button className="rounded border border-gray-300 px-4 text-sm hover:bg-gray-50 disabled:opacity-40" disabled={busy || !text.trim()} onClick={submitScan}>Use</button>
          <button className="inline-flex items-center gap-1.5 rounded px-4 text-sm text-white" style={{ background: BRAND }} onClick={() => setCam(true)} data-testid="button-bundle-camera"><Camera className="h-4 w-4" /> Camera</button>
        </div>
        <div className="mt-1 text-xs text-gray-500">On line: scanning puts the bundle on the line straight away. Off line: scan the bundle, then enter the perfects and rejects. The camera reads the barcode or the QR code on the ticket; on an iPad or phone you can also open the camera app, point it at the QR code and it opens that bundle here.</div>
        {cam && (
          <CameraDialog
            continuous={mode === "on"}
            title={mode === "on" ? "Scan bundles on to the line" : "Scan a bundle off the line"}
            description={mode === "on" ? "Hold each ticket in front of the camera. It stays open for the next one." : "Hold the ticket in front of the camera. Then enter the perfects and rejects."}
            message={err || msg}
            onClose={() => setCam(false)}
            onCode={(raw) => handleCode(raw, true)}
          />
        )}

        {current && (
          <div className="mt-4 rounded border border-gray-200 bg-gray-50 p-3">
            <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
              <span className="font-semibold">Bundle {no3(current.no)}</span>
              <span>size {current.size}, {current.qty} units</span>
              <span className={"rounded px-2 py-0.5 text-xs " + pill[status(current)]}>{label[status(current)]}{current.onLine ? " " + time(current.onLine) : ""}{current.offLine ? " to " + time(current.offLine) : ""}</span>
              <button className="ml-auto text-xs underline text-gray-600" onClick={() => setSel(null)}>Close</button>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
              <label className="block text-xs text-gray-600">Perfects<input className={inp} type="number" min={0} max={current.qty} inputMode="numeric" placeholder={String(current.qty - (Number(rejects) || 0))} value={perfects} onChange={(e) => setPerfects(e.target.value)} /></label>
              <label className="block text-xs text-gray-600">Rejects<input className={inp} type="number" min={0} max={current.qty} inputMode="numeric" placeholder="0" value={rejects} onChange={(e) => setRejects(e.target.value)} /></label>
              <label className="block text-xs text-gray-600">Rework<input className={inp} type="number" min={0} max={current.qty} inputMode="numeric" placeholder="0" value={reworks} onChange={(e) => setReworks(e.target.value)} /></label>
              <label className="block text-xs text-gray-600">Sorter<input className={inp} value={sorter} onChange={(e) => setSorter(e.target.value)} /></label>
              <label className="block text-xs text-gray-600">Examiner<input className={inp} value={examiner} onChange={(e) => setExaminer(e.target.value)} /></label>
              <label className="block text-xs text-gray-600">Packer<input className={inp} value={packer} onChange={(e) => setPacker(e.target.value)} /></label>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="rounded px-4 py-2 text-sm text-white disabled:opacity-40" style={{ background: BRAND }} disabled={busy} onClick={saveOff}>{current.offLine ? "Update off line" : "Off line"}</button>
              {!current.onLine && <button className="rounded border border-gray-300 bg-white px-4 py-2 text-sm hover:bg-gray-50 disabled:opacity-40" disabled={busy} onClick={() => post(current.no, "on")}>On line</button>}
              {(current.onLine || current.offLine) && <button className="rounded border border-gray-300 bg-white px-4 py-2 text-sm hover:bg-gray-50 disabled:opacity-40" disabled={busy} onClick={() => post(current.no, "undo")}>{current.offLine ? "Take off line back" : "Take on line back"}</button>}
            </div>
            <div className="mt-1 text-xs text-gray-500">Perfects and rejects must make the {current.qty} in the bundle. Leave perfects blank and it is worked out. Rework is part of the perfects: garments that came off usable but needed fixing.</div>
            <BundleVerbs runId={String(params.id)} b={current} onDone={(m) => { setMsg(m); load(); }} onError={setErr} />
          </div>
        )}
      </div>

      {/* Recon, size by size */}
      <div className="mb-4 overflow-x-auto rounded border border-gray-200 bg-white p-3">
        <div className="mb-2 text-sm font-semibold">Recon, size by size</div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs  text-gray-500">
              <th className="py-1.5 pr-3">Size</th><th className="py-1.5 pr-3 text-right">Cut</th><th className="py-1.5 pr-3 text-right">Bundles</th><th className="py-1.5 pr-3 text-right">On line</th><th className="py-1.5 pr-3 text-right">Off line</th><th className="py-1.5 pr-3 text-right">Perfects</th><th className="py-1.5 pr-3 text-right">Rework</th><th className="py-1.5 pr-3 text-right">Rejects</th><th className="py-1.5 text-right">Still to come off</th>
            </tr>
          </thead>
          <tbody>
            {[...recon!.rows, recon!.total].map((r, i, a) => (
              <tr key={r.size} className={"border-b last:border-0 " + (i === a.length - 1 ? "border-t-2 font-semibold" : "")}>
                <td className="py-1.5 pr-3">{r.size}</td><td className="py-1.5 pr-3 text-right">{r.cut}</td><td className="py-1.5 pr-3 text-right">{r.bundles}</td><td className="py-1.5 pr-3 text-right">{r.onLine}</td><td className="py-1.5 pr-3 text-right">{r.offLine}</td><td className="py-1.5 pr-3 text-right">{r.perfects}</td><td className="py-1.5 pr-3 text-right">{r.rework}</td><td className="py-1.5 pr-3 text-right">{r.rejects}</td><td className="py-1.5 text-right">{r.cut - r.offLine}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-2 text-xs text-gray-500">On the line now: {t.onLine - t.offLine} units. Rejects are {t.offLine ? ((t.rejects / t.offLine) * 100).toFixed(1) + "%" : "-"} of the units that have come off the line.</div>
      </div>

      {/* Bundles */}
      <div className="rounded border border-gray-200 bg-white p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="text-sm font-semibold">Bundles</div>
          {([["all", "All"], ["todo", "Not started"], ["on", "On line"], ["off", "Off line"], ["rejects", "With rejects"], ["rework", "With rework"]] as [Filter, string][]).map(([k, l]) => (
            <button key={k} className={"rounded-full border px-2.5 py-0.5 text-xs " + (filter === k ? "border-transparent text-white" : "border-gray-300 hover:bg-gray-50")} style={filter === k ? { background: BRAND } : undefined} onClick={() => setFilter(k)}>{l}</button>
          ))}
          <span className="text-xs text-gray-500">{shown.length} shown</span>
          <div className="ml-auto inline-flex overflow-hidden rounded border border-gray-300 text-xs" role="tablist" aria-label="Bundle view">
            {([["lanes", "Lanes"], ["grid", "Grid"]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={view === k} data-testid={"view-" + k} className={"px-3 py-1 " + (view === k ? "text-white" : "bg-white text-gray-700 hover:bg-gray-50")} style={view === k ? { background: BRAND } : undefined} onClick={() => setView(k)}>{l}</button>)}
          </div>
        </div>
        {view === "lanes" ? <BundleLanes bundles={shown} sel={sel} onPick={setSel} /> : <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
          {shown.map((b) => (
            <button key={b.no} className={"rounded border p-2 text-left text-xs hover:border-gray-500 " + (sel === b.no ? "border-2 border-gray-800" : "border-gray-200")} onClick={() => setSel(b.no)}>
              <div className="flex items-center justify-between"><span className="font-mono text-sm font-semibold">{no3(b.no)}</span><span className="text-gray-500">{b.size}</span></div>
              <div className="text-gray-500">{b.qty} units</div>
              <div className={"mt-1 inline-block rounded px-1.5 py-0.5 " + pill[status(b)]}>{label[status(b)]}</div>
              {b.rejects > 0 && <div className="mt-0.5 text-red-700">{b.rejects} reject{b.rejects === 1 ? "" : "s"}</div>}
              {(b.reworks || 0) > 0 && <div className="mt-0.5 text-amber-700">{b.reworks} rework</div>}
            </button>
          ))}
        </div>}
      </div>
    </div>
  );
}

// The other things that happen to a bundle: part of it rejected (with the reason), split in two, lost, or its ticket reissued. Each is logged.
function BundleVerbs({ runId, b, onDone, onError }: { runId: string; b: Bundle; onDone: (m: string) => void; onError: (m: string) => void }) {
  const [verb, setVerb] = useState<"" | "reject" | "split" | "lost" | "reissue">(""); const [qty, setQty] = useState("1"); const [reason, setReason] = useState(""); const [note, setNote] = useState("");
  const [defects, setDefects] = useState<string[]>([]);
  useEffect(() => { fetch("/api/reasons?kind=defect").then((r) => r.json()).then((j) => setDefects((j.reasons || []).map((x: any) => x.name))).catch(() => undefined); }, []);
  const go = async () => {
    onError("");
    try {
      const r = await api<any>("/bundles/" + runId + "/" + b.no + "/" + verb, { method: "POST", body: JSON.stringify({ qty: Number(qty), reason, note }) });
      setVerb(""); setNote("");
      onDone(verb === "split" ? "Bundle " + String(b.no).padStart(3, "0") + " split: the new bundle is " + String(r.newNo).padStart(3, "0") + ". Print its ticket." : verb === "reissue" ? "Ticket reissued. Print it again." : verb === "lost" ? "Bundle marked lost." : "Reject recorded.");
    } catch (e: any) { onError(e.message); }
  };
  return (
    <div className="mt-3 border-t pt-2" data-testid="bundle-verbs">
      <div className="flex flex-wrap items-center gap-2 text-xs"><span className="text-gray-500">Something else happened:</span>
        {(["reject", "split", "lost", "reissue"] as const).map((v) => <button key={v} className={"rounded-full border px-2.5 py-0.5 " + (verb === v ? "border-gray-800 bg-gray-100" : "border-gray-300")} onClick={() => setVerb(verb === v ? "" : v)} data-testid={"verb-" + v}>{{ reject: "Reject some", split: "Split", lost: "Lost", reissue: "Reissue ticket" }[v]}</button>)}
        {b.status === "lost" && <span className="font-medium text-red-700">This bundle is marked lost</span>}
        {(b.reissued || 0) > 0 && <span className="text-gray-500">Ticket reissued {b.reissued} time{b.reissued === 1 ? "" : "s"}</span>}
      </div>
      {verb && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          {(verb === "reject" || verb === "split") && <label className="text-xs text-gray-600">{verb === "reject" ? "Units rejected" : "Units to split off"}<input className="mt-0.5 block h-8 w-20 rounded border border-gray-300 px-2 text-sm" type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Units" /></label>}
          {verb === "reject" && <label className="text-xs text-gray-600">Why<select className="mt-0.5 block h-8 rounded border border-gray-300 px-2 text-sm" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reject reason"><option value="">Choose</option>{defects.map((d) => <option key={d}>{d}</option>)}</select></label>}
          {verb === "lost" && <label className="text-xs text-gray-600">Where it was last seen<input className="mt-0.5 block h-8 w-56 rounded border border-gray-300 px-2 text-sm" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Last seen" /></label>}
          <button className="rounded px-3 py-1.5 text-sm text-white" style={{ background: BRAND }} onClick={go} data-testid="verb-go">Save</button>
        </div>
      )}
    </div>
  );
}

// How far the run has got, in units: on the line, off the line, and what came off perfect, with rework and rejects.
function RunProgress({ bundles }: { bundles: Bundle[] }) {
  const total = bundles.reduce((a, b) => a + b.qty, 0) || 1;
  const on = bundles.filter((b) => b.onLine).reduce((a, b) => a + b.qty, 0);
  const off = bundles.filter((b) => b.offLine).reduce((a, b) => a + b.qty, 0);
  const rej = bundles.reduce((a, b) => a + (b.offLine ? b.rejects : 0), 0);
  const rw = bundles.reduce((a, b) => a + (b.offLine ? b.reworks || 0 : 0), 0);
  const bar = (label: string, n: number) => {
    const pct = Math.round((n / total) * 100);
    return (
      <div className="flex items-center gap-2" data-testid={"run-progress-" + label}>
        <div className="w-28 shrink-0 text-xs text-gray-600">{label}</div>
        <div className="h-4 flex-1 overflow-hidden rounded bg-gray-100"><div className="h-full rounded" style={{ width: pct + "%", background: BRAND }} /></div>
        <div className="w-36 shrink-0 text-right text-xs tabular-nums text-gray-600">{n.toLocaleString("en-ZA")} of {total.toLocaleString("en-ZA")} ({pct}%)</div>
      </div>
    );
  };
  return (
    <div className="mb-4 space-y-1.5 rounded border border-gray-200 bg-white p-3" data-testid="run-progress">
      {bar("On the line", on)}
      {bar("Off the line", off)}
      <div className="pl-[7.5rem] text-xs text-gray-500">{rw} needed rework and {rej} were rejects, of the {off.toLocaleString("en-ZA")} units that have come off the line.</div>
    </div>
  );
}

// The bundles in three lanes, left to right the way they move: not started, on the line, off the line. A bundle that has been on the line a long time is flagged.
function BundleLanes({ bundles, sel, onPick }: { bundles: Bundle[]; sel: number | null; onPick: (no: number) => void }) {
  const lanes = [
    { key: "todo", title: "Not started", list: bundles.filter((b) => !b.onLine) },
    { key: "on", title: "On the line", list: bundles.filter((b) => b.onLine && !b.offLine) },
    { key: "off", title: "Off the line", list: bundles.filter((b) => b.offLine) },
  ];
  const old = (b: Bundle) => b.onLine && !b.offLine && Date.now() - Date.parse(b.onLine) > 4 * 3600 * 1000;
  return (
    <div className="grid gap-3 md:grid-cols-3" data-testid="bundle-lanes">
      {lanes.map((l) => (
        <div key={l.key} className="rounded border border-gray-200 bg-gray-50" data-testid={"lane-" + l.key}>
          <div className="flex items-baseline justify-between border-b border-gray-200 px-3 py-2">
            <span className="text-sm font-semibold">{l.title}</span>
            <span className="text-xs text-gray-500">{l.list.length} bundles, {l.list.reduce((a, b) => a + b.qty, 0).toLocaleString("en-ZA")} units</span>
          </div>
          <div className="grid max-h-96 grid-cols-2 gap-2 overflow-y-auto p-2">
            {l.list.map((b) => (
              <button key={b.no} onClick={() => onPick(b.no)} className={"rounded border bg-white p-2 text-left text-xs hover:border-gray-500 " + (sel === b.no ? "border-2 border-gray-800" : old(b) ? "border-amber-400" : "border-gray-200")}>
                <div className="flex items-center justify-between"><span className="font-mono text-sm font-semibold">{String(b.no).padStart(3, "0")}</span><span className="text-gray-500">{b.size}</span></div>
                <div className="text-gray-500">{b.qty} units{b.onLine && !b.offLine ? ", since " + b.onLine.slice(11, 16) : ""}</div>
                {old(b) && <div className="text-amber-700">On the line a long time</div>}
                {b.offLine && (b.reworks || 0) > 0 && <div className="text-amber-700">{b.reworks} rework</div>}
                {b.offLine && b.rejects > 0 && <div className="text-red-700">{b.rejects} reject{b.rejects === 1 ? "" : "s"}</div>}
              </button>
            ))}
            {!l.list.length && <div className="col-span-2 p-3 text-center text-xs text-gray-400">None</div>}
          </div>
        </div>
      ))}
    </div>
  );
}
