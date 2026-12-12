import { useEffect, useState } from "react";
import { fgApi, send } from "@/lib/erpApi";
import { Tile, TileGrid, PagedTiles, Step } from "@/modules/kiosk/tablet/ui";
import { type TabletProps as Props, Loading, needName, useDone } from "@/modules/kiosk/tablet/common";

export function GateTablet({ who, setHomeHandler }: Props) {
  const [rows, setRows] = useState<any[] | null>(null); const [s, setS] = useState<any>(null); const d = useDone();
  const load = () => fgApi<any[]>("/shipments").then((l) => setRows(l.filter((x) => x.status === "planned"))).catch((e) => d.say(e.message, true));
  useEffect(() => { load(); }, []);
  useEffect(() => { setHomeHandler(s ? () => setS(null) : null); return () => setHomeHandler(null); }, [s]);
  if (!rows) return <Loading />;
  if (s) return <>{<Step title={s.shipNo} emoji="🚚" onBack={() => setS(null)}>
    <div className="flex h-full flex-col gap-3"><div className="shrink-0 rounded-2xl border-4 border-gray-300 bg-white p-4 text-2xl"><b>{s.customerName}</b><div className="text-lg text-gray-600">{s.cartons} cartons · {s.units} garments · {s.carrier} {s.vehicleReg}</div></div>
      <div className="min-h-0 flex-1"><TileGrid cols={2}><Tile emoji="🚚" label="Let it go" sub={"Signed by " + (who || "…")} tone="green" onClick={async () => { if (!who) { d.say(needName, true); return; } try { await fgApi("/shipments/" + s.id + "/ship", send("POST", { signedBy: who, signature: who })); d.say(s.shipNo + " has gone."); setS(null); load(); } catch (e: any) { d.say(s.shipNo + ": " + e.message, true); } }} /><Tile emoji="✋" label="Hold it" sub="Do not release" tone="red" onClick={() => setS(null)} /></TileGrid></div></div></Step>}{d.el}</>;
  return <>{<Step title="Waiting at the gate" emoji="🚚"><PagedTiles items={rows} perPage={6} empty="Nothing is waiting" render={(x) => <Tile key={x.id} emoji="📦" label={x.shipNo} sub={x.customerName + " · " + x.cartons + " cartons"} small tone="gray" onClick={() => setS(x)} />} /></Step>}{d.el}</>;
}
