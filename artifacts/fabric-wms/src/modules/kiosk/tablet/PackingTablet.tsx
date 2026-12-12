import { useEffect, useState } from "react";
import { fgApi, send } from "@/lib/erpApi";
import { Tile, TileGrid, PagedTiles, NumPad, ScanPanel, Step } from "@/modules/kiosk/tablet/ui";
import { Lead } from "@/modules/kiosk/tablet/pic";
import { type TabletProps as Props, Loading, needName, useDone } from "@/modules/kiosk/tablet/common";

// Pick the order being packed, open a carton, scan each garment's barcode (camera or scanner, one after another), close the carton with its weight.
export function PackingTablet({ who, setHomeHandler }: Props) {
  void who;
  const [picks, setPicks] = useState<any[] | null>(null); const [pick, setPick] = useState<any>(null); const [cart, setCart] = useState<number | null>(null); const [weighing, setWeighing] = useState(false); const [kg, setKg] = useState(""); const [last, setLast] = useState(""); const [inCarton, setInCarton] = useState(0); const d = useDone();
  useEffect(() => { fgApi<any[]>("/picks").then((l) => setPicks(l.filter((p) => ["picked", "unpicked", "packed"].includes(p.status)))).catch((e) => d.say(e.message, true)); }, []);
  useEffect(() => { setHomeHandler(pick ? () => { setPick(null); setCart(null); setWeighing(false); } : null); return () => setHomeHandler(null); }, [pick]);
  const reload = (id: number | string) => fgApi<any>("/picks/" + id).then(setPick).catch((e) => d.say(e.message, true));
  if (!picks) return <Loading />;
  if (!pick) return <>{<Step title="Which order are you packing?" emoji="🎁"><PagedTiles items={picks} perPage={6} empty="Nothing to pack" render={(p) => <Tile key={p.id} emoji="📦" label={p.pickNo} sub={p.soNo + " · " + p.customer} small tone="gray" onClick={() => { setCart(null); setInCarton(0); setLast(""); reload(p.id); }} />} /></Step>}{d.el}</>;
  const picked = pick.lines.reduce((a: number, l: any) => a + l.qtyPicked, 0), packed = pick.packed.reduce((a: number, x: any) => a + x.qty, 0);
  if (weighing) return <>{<Step title="How heavy is the carton?" emoji="⚖️" onBack={() => setWeighing(false)}><NumPad value={kg} onChange={setKg} onOk={async () => { try { await fgApi("/cartons/" + cart + "/close", send("POST", { weightKg: Number(kg) })); d.say("Carton closed: " + kg + " kg"); setCart(null); setWeighing(false); setKg(""); setInCarton(0); reload(pick.id); } catch (e: any) { d.say(e.message, true); } }} okLabel="Close the carton" label="Kilograms" max={3} /></Step>}{d.el}</>;
  if (!cart) return <>{<Step title={pick.pickNo + " · " + pick.customer} emoji="🎁" onBack={() => setPick(null)}>
    <div className="flex h-full flex-col gap-3"><div className="shrink-0 rounded-2xl border-4 border-gray-300 bg-white p-4 text-3xl" data-testid="pack-summary">Picked <b>{picked}</b> · packed <b>{packed}</b> · cartons <b>{pick.cartons.length}</b></div>
      <div className="min-h-0 flex-1"><TileGrid cols={1}><Tile emoji="📦" label="Open a new carton" tone="green" onClick={async () => { try { const c = await fgApi<any>("/picks/" + pick.id + "/cartons", send("POST", {})); setCart(c.id); setInCarton(0); setLast(""); reload(pick.id); } catch (e: any) { d.say(e.message, true); } }} /></TileGrid></div></div></Step>}{d.el}</>;
  return <>{<Step title={"Carton open · " + inCarton + " in it"} emoji="📦" onBack={() => setCart(null)} right={<button type="button" className="h-full rounded-2xl border-4 border-green-700 bg-green-600 px-6 text-2xl font-semibold text-white disabled:opacity-40" disabled={inCarton === 0} onClick={() => setWeighing(true)} data-testid="close-carton"><Lead>✅ Close carton</Lead></button>}>
    <ScanPanel emoji="👕" continuous status={last} prompt="Scan each garment" onScan={async (code) => { try { const r = await fgApi<any>("/cartons/" + cart + "/scan", send("POST", { barcode: code, qty: 1 })); setInCarton((n) => n + 1); setLast(r.skuCode + " (" + r.packedOnPick + " of " + r.picked + ")"); reload(pick.id); } catch (e: any) { setLast(e.message); d.say(e.message, true); } }} /></Step>}{d.el}</>;
}
