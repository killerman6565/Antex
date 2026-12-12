import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";
import { Tile, TileGrid, PagedTiles, NumPad, Step } from "@/modules/kiosk/tablet/ui";
import { call, j } from "@/modules/kiosk/tablet/StoreFlows";
import { TextPad } from "@/modules/kiosk/tablet/StoreUnexpected";
import { Loading } from "@/modules/kiosk/tablet/common";

// Make a cut sheet (job) at the tablet so fabric can be issued to it. The same calls as the Jobs page: the orders waiting for fabric come from /api/om/orders
// (open orders with no job yet) and the job is made with POST /api/jobs. Simple mode: one fabric and the total metres, no markers. A job always carries an order number, so
// fabric is never issued without one: an order with no PO number, or an order that is not on the list, is given a number by typing it.
type Say = (text: string, error?: boolean) => void;
const iso = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "");

/** Open orders with no job yet, earliest delivery first (the test the Jobs page uses). */
const waitingOrders = (orders: unknown, jobs: any[]): any[] => (Array.isArray(orders) ? orders : [])
  .filter((o) => o && !/dispatched|cancel/i.test(String(o.status || "")) && !jobs.some((x) => (x.orderId && String(x.orderId) === String(o.id)) || (!x.orderId && x.orderNo && x.orderNo === o.orderNo)))
  .sort((a, b) => (iso(a.deliveryDate) || "9999").localeCompare(iso(b.deliveryDate) || "9999"));

export function NewJobFlow({ who, say, onExit, onCreated }: { who: string; say: Say; onExit: () => void; onCreated: (job: any) => void }) {
  const { t } = useLang();
  const [stage, setStage] = useState<"order" | "typeOrder" | "units" | "quality" | "colour" | "metres">("order");
  const [orders, setOrders] = useState<any[] | null>(null); const [cat, setCat] = useState<any[]>([]);
  const [order, setOrder] = useState({ orderId: "", orderNo: "", customer: "", style: "", deliveryDate: "", units: 0 });
  const [typed, setTyped] = useState(""); const [num, setNum] = useState(""); const [quality, setQuality] = useState<any>(null); const [type, setType] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => {
    Promise.all([call<any>("/api/om/orders").catch(() => []), call<any>("/api/jobs").catch(() => []), call<any>("/api/settings/fabric-catalogue").catch(() => [])]).then(([os, jobs, fabrics]) => {
      setOrders(waitingOrders(os, Array.isArray(jobs) ? jobs : []));
      setCat((Array.isArray(fabrics) ? fabrics : []).filter((q) => q && !q.archived && (q.colours || []).some((c: any) => !c.archived)));
    });
  }, []);

  const create = async (metres: number) => {
    if (!who) { say("Touch the name button at the top and put your name in first.", true); return; }
    setBusy(true);
    try {
      const job = await call<any>("/api/jobs", j("POST", {
        orderNo: order.orderNo, orderId: order.orderId, customer: order.customer, patternStyle: order.style, deliveryDate: order.deliveryDate, unitsRequired: order.units, createdBy: who,
        lines: [{ type, role: "Body", requiredMetres: metres }],
      }));
      onCreated(job);
    } catch (e: any) { say(e.message, true); } finally { setBusy(false); }
  };

  if (stage === "order") {
    if (!orders) return <Loading />;
    return <Step title="Which order?" emoji="📤" onBack={onExit}>
      <div className="flex h-full min-h-0 flex-col gap-2">
        <div className="min-h-0 flex-1"><PagedTiles items={orders} perPage={6} cols={2} empty="No orders are waiting for fabric" render={(o) => <Tile key={o.id} emoji="🧾" small tone="gray" label={o.orderNo || "No PO number"}
          sub={[o.client, o.styleName || o.garmentType, (Number(o.orderedQuantity) || 0) + " units", o.deliveryDate ? "due " + iso(o.deliveryDate) : ""].filter(Boolean).join(" · ")}
          onClick={() => {
            const next = { orderId: String(o.id), orderNo: String(o.orderNo || ""), customer: String(o.client || ""), style: String(o.styleName || o.garmentType || ""), deliveryDate: iso(o.deliveryDate), units: Number(o.orderedQuantity) || 0 };
            setOrder(next); setNum("");
            if (!next.orderNo) { setTyped(""); setStage("typeOrder"); } else if (!(next.units > 0)) setStage("units"); else setStage("quality");
          }} />} /></div>
        <button type="button" onClick={() => { setOrder({ orderId: "", orderNo: "", customer: "", style: "", deliveryDate: "", units: 0 }); setTyped(""); setStage("typeOrder"); }} data-testid="type-order" className="h-16 w-full shrink-0 rounded-2xl border-4 border-amber-500 bg-amber-100 text-2xl font-semibold text-amber-950 active:bg-amber-200">{t("Order not on the list? Type the order number")}</button>
      </div></Step>;
  }
  if (stage === "typeOrder") return <Step title="Order or PO number" emoji="🧾" onBack={() => setStage("order")}>
    <TextPad value={typed} onChange={setTyped} label="Order or PO number" onOk={() => { setOrder((o) => ({ ...o, orderNo: typed.trim() })); setNum(""); setStage(order.units > 0 ? "quality" : "units"); }} /></Step>;
  if (stage === "units") return <Step title={order.orderNo + ": how many garments?"} emoji="🧾" onBack={() => setStage(order.orderId ? "order" : "typeOrder")}>
    <NumPad max={6} value={num} onChange={setNum} label="Garments on the order" okLabel="Next" onOk={() => { setOrder((o) => ({ ...o, units: Number(num) })); setNum(""); setStage("quality"); }} okDisabled={!(Number(num) > 0)} /></Step>;
  if (stage === "quality") return <Step title={order.orderNo + ": which fabric?"} emoji="🧵" onBack={() => setStage(order.units > 0 && order.orderId ? "order" : "units")}>
    <PagedTiles items={cat} perPage={8} cols={4} empty="No fabrics are set up" render={(q) => <Tile key={q.id || q.quality} emoji="🧵" label={q.quality} small tone="gray" onClick={() => { setQuality(q); setStage("colour"); }} />} /></Step>;
  if (stage === "colour") return <Step title={(quality && quality.quality) + ": which colour?"} emoji="🎨" onBack={() => setStage("quality")}>
    <PagedTiles items={(((quality && quality.colours) || []) as any[]).filter((c) => !c.archived)} perPage={8} cols={4} render={(c) => <Tile key={c.colour} emoji="🎨" label={c.colour} small tone="gray"
      onClick={() => { setType(((quality && quality.quality) + " " + c.colour).trim()); setNum(""); setStage("metres"); }} />} /></Step>;
  return <Step title={order.orderNo + " · " + type} emoji="📏" onBack={() => setStage("colour")}>
    <div className="grid h-full min-h-0 grid-cols-[2fr_1fr] gap-3">
      <NumPad decimal max={7} value={num} onChange={setNum} label="Total metres needed" hint={order.units + " garments"} okLabel="Make the cut sheet" okDisabled={busy || !(Number(num) > 0)} onOk={() => create(Number(num))} />
      <TileGrid cols={1}><div className="rounded-2xl border-4 border-gray-300 bg-white p-3 text-center text-lg text-gray-700">{t("The cut sheet is made for this order. Next you scan the rolls to issue.")}</div></TileGrid>
    </div></Step>;
}
