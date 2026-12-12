import { useEffect, useState } from "react";
import { addDays, format } from "date-fns";
import { useDcRejects } from "@/modules/om/hooks/use-quality";
import { fieldCls, useAveragePrice, useRobotQuality } from "./qmsApi";

const KEY = "qms-copq";
const rand = (n: number) => "R " + Math.round(n).toLocaleString("en-ZA");

// What poor quality cost in the last 30 days, in rand. Numbers like a reject rate go over people's heads; rand and cents do not. It is an
// estimate: scrapped units and DC rejects are valued at the average price the factory is paid per garment, reworked units at a share of it.
// The hidden cost (lost orders, reputation, time spent chasing) is a multiple of the direct cost: 4 to 6 times is the usual rule of
// thumb. All three numbers can be changed, and are remembered on this device.
export function CostOfPoorQuality() {
  const { data: robot } = useRobotQuality();
  const { data: avg = 0 } = useAveragePrice();
  const { data: dc = [] } = useDcRejects();
  const [price, setPrice] = useState("");
  const [reworkPct, setReworkPct] = useState("20");
  const [mult, setMult] = useState("4");

  useEffect(() => {
    try {
      const s = JSON.parse(window.localStorage.getItem(KEY) || "{}");
      if (s.price) setPrice(String(s.price));
      if (s.reworkPct) setReworkPct(String(s.reworkPct));
      if (s.mult) setMult(String(s.mult));
    } catch { /* storage can be blocked */ }
  }, []);
  const remember = (p: string, r: string, m: string) => {
    try { window.localStorage.setItem(KEY, JSON.stringify({ price: p, reworkPct: r, mult: m })); } catch { /* storage can be blocked */ }
  };

  const unit = parseFloat(price) > 0 ? parseFloat(price) : avg;
  const from = format(addDays(new Date(), -30), "yyyy-MM-dd");
  const scrapped = robot ? robot.rejects : 0;
  const reworked = robot ? robot.reworks : 0;
  const dcUnits = dc.filter((r) => r.day >= from).reduce((s, r) => s + r.qty, 0);
  const rw = Math.max(0, parseFloat(reworkPct) || 0) / 100;
  const direct = unit * (scrapped + dcUnits) + unit * rw * reworked;
  const m = Math.max(1, parseFloat(mult) || 1);
  const have = unit > 0 && (scrapped > 0 || reworked > 0 || dcUnits > 0);

  return (
    <div className="rounded-lg border bg-card p-4">
      <h2 className="mb-1 text-base font-semibold">Cost of poor quality, last 30 days</h2>
      <div className="text-xs text-muted-foreground">An estimate in rand. The direct cost is what was scrapped, rejected at the DC and reworked. The hidden cost is a multiple of it.</div>
      {/* Two result tiles and the three assumptions, all in one row of equal height; every label sits at the top of its box and every
          number or input at the same level underneath, so nothing floats lower than its neighbour. */}
      <div className="mt-3 grid items-stretch gap-3 sm:grid-cols-[1fr_1fr_1.6fr]">
        <div className="flex flex-col justify-between rounded-md border bg-muted/30 p-3">
          <div className="text-xs  text-muted-foreground">Direct cost</div>
          <div className="my-1 text-2xl font-semibold leading-tight">{have ? rand(direct) : "-"}</div>
          <div className="text-xs text-muted-foreground">{scrapped} scrapped, {dcUnits} rejected at the DC, {reworked} reworked</div>
        </div>
        <div className="flex flex-col justify-between rounded-md border bg-muted/30 p-3">
          <div className="text-xs  text-muted-foreground">With hidden cost (x{m})</div>
          <div className="my-1 text-2xl font-semibold leading-tight text-red-700">{have ? rand(direct * m) : "-"}</div>
          <div className="text-xs text-muted-foreground">Lost orders, reputation, chasing</div>
        </div>
        <div className="grid grid-cols-3 gap-2 rounded-md border p-3">
          <label className="flex flex-col justify-between gap-1 text-xs font-medium leading-tight">
            <span>Price per garment (R)</span>
            <input className={fieldCls} type="number" min={0} placeholder={avg ? String(avg) : "0"} value={price} onChange={(e) => { setPrice(e.target.value); remember(e.target.value, reworkPct, mult); }} />
          </label>
          <label className="flex flex-col justify-between gap-1 text-xs font-medium leading-tight">
            <span>Rework cost (% of price)</span>
            <input className={fieldCls} type="number" min={0} value={reworkPct} onChange={(e) => { setReworkPct(e.target.value); remember(price, e.target.value, mult); }} />
          </label>
          <label className="flex flex-col justify-between gap-1 text-xs font-medium leading-tight">
            <span>Hidden cost multiple</span>
            <input className={fieldCls} type="number" min={1} step={0.5} value={mult} onChange={(e) => { setMult(e.target.value); remember(price, reworkPct, e.target.value); }} />
          </label>
        </div>
      </div>
      {!have && <div className="mt-2 text-xs text-muted-foreground">It fills in once the lines enter rejects and reworks (Production Robot, Enter scores) and the Settings garments have a price.</div>}
    </div>
  );
}
