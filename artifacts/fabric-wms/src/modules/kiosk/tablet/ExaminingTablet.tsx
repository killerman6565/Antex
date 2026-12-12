import { useEffect, useState } from "react";
import { qualityApi, send } from "@/lib/erpApi";
import { api } from "@/modules/robot/lib/api";
import { parseBundleScan } from "@/lib/bundlePrint";
import { Tile, TileGrid, PagedTiles, NumPad, ScanPanel, Step, emojiFor } from "@/modules/kiosk/tablet/ui";
import { type TabletProps as Props, Loading, needName, useDone } from "@/modules/kiosk/tablet/common";

export function ExaminingTablet({ who, setHomeHandler }: Props) {
  const [b, setB] = useState<any>(null); const [step, setStep] = useState<"scan" | "choose" | "count" | "why" | "sev">("scan"); const [rej, setRej] = useState("0"); const [reason, setReason] = useState(""); const [names, setNames] = useState<string[]>([]); const d = useDone();
  useEffect(() => { qualityApi<any>("/defect-names").then((x) => setNames(x.names || [])).catch(() => undefined); }, []);
  useEffect(() => { setHomeHandler(step !== "scan" ? () => { setStep("scan"); setB(null); } : null); return () => setHomeHandler(null); }, [step]);
  const save = async (r: number, why: string, severity: string) => {
    try {
      await api("/bundles/" + b.runId + "/scan", { method: "POST", body: JSON.stringify({ no: b.no, event: "off", rejects: r, perfects: b.qty - r, examiner: who }) });
      if (r > 0) await qualityApi("/bundle-rejects", send("POST", { runId: b.runId, bundleNo: b.no, qty: r, reason: why, severity, stage: "examining", operator: who }));
      d.say("Bundle " + String(b.no).padStart(3, "0") + ": " + (b.qty - r) + " good" + (r ? ", " + r + " bad" : "")); setStep("scan"); setB(null);
    } catch (e: any) { d.say(e.message, true); }
  };
  const head = b ? "Bundle " + String(b.no).padStart(3, "0") + " · size " + b.size + " · " + b.qty + " garments" : "";
  if (step === "scan") return <>{<Step title="Scan the bundle ticket" emoji="🔍"><ScanPanel emoji="🏷️" prompt="Scan the bundle ticket" onScan={async (raw) => { const p = parseBundleScan(raw); if (!p || !p.runId) { d.say("Scan the whole ticket.", true); return; } try { const run = await api<any>("/bundles/" + p.runId); const x = run.bundles.find((y: any) => y.no === p.no); if (!x) { d.say("Bundle " + p.no + " is not in that run.", true); return; } setB({ runId: p.runId, no: p.no, qty: x.qty, size: x.size }); setRej("0"); setStep("choose"); } catch (e: any) { d.say(e.message, true); } }} /></Step>}{d.el}</>;
  if (step === "choose") return <>{<Step title={head} emoji="🔍" onBack={() => { setStep("scan"); setB(null); }}><TileGrid cols={2}><Tile emoji="👍" label="All good" tone="green" onClick={() => save(0, "", "")} /><Tile emoji="👎" label="Some are bad" tone="red" onClick={() => setStep("count")} /></TileGrid></Step>}{d.el}</>;
  if (step === "count") return <>{<Step title="How many are bad?" emoji="🔍" onBack={() => setStep("choose")}><NumPad value={rej} onChange={setRej} max={3} label="Bad garments" okLabel="Next" onOk={() => (Number(rej) > b.qty ? d.say("There are only " + b.qty + " in the bundle.", true) : Number(rej) === 0 ? save(0, "", "") : setStep("why"))} /></Step>}{d.el}</>;
  if (step === "why") return <>{<Step title={rej + " bad. What was wrong?"} emoji="🔍" onBack={() => setStep("count")}><PagedTiles items={names} perPage={9} render={(n) => <Tile key={n} emoji={emojiFor(n)} label={n} small tone="amber" onClick={() => { setReason(n); setStep("sev"); }} />} /></Step>}{d.el}</>;
  return <>{<Step title={reason + ": how bad?"} emoji="🔍" onBack={() => setStep("why")}><TileGrid cols={3}><Tile emoji="🟡" label="Minor" tone="amber" onClick={() => save(Number(rej), reason, "Minor")} /><Tile emoji="🟠" label="Major" tone="amber" onClick={() => save(Number(rej), reason, "Major")} /><Tile emoji="🔴" label="Critical" tone="red" onClick={() => save(Number(rej), reason, "Critical")} /></TileGrid></Step>}{d.el}</>;
}
