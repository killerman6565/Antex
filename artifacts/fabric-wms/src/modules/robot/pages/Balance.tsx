import { useEffect, useState } from "react";
import { Link } from "wouter";
import BalancePanel from "../components/BalancePanel";
import { api } from "../lib/api";
import { todayStr, type Config } from "../lib/calc";
import { emptyRef, fetchRef, type RefData } from "@/lib/ref";

// /robot/balance?line=<robot line id>&date=YYYY-MM-DD&garment=<ref garment id>
export default function Balance() {
  const q = new URLSearchParams(window.location.search);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [ref, setRef] = useState<RefData>(emptyRef());
  const [lineId, setLineId] = useState(q.get("line") || "");
  const [date, setDate] = useState(q.get("date") || todayStr());
  const [garment, setGarment] = useState(q.get("garment") || "");

  useEffect(() => {
    api<Config>("/config").then((c) => {
      setCfg(c);
      setLineId((cur) => cur || (c.lines[0] ? c.lines[0].id : ""));
    });
    fetchRef().then(setRef).catch(() => undefined);
  }, []);

  const sel = "h-8 rounded border border-gray-300 bg-white px-2 text-sm";
  if (!cfg) return <div className="p-6 text-sm text-gray-500">Loading...</div>;
  return (
    <div className="max-w-7xl p-4 md:p-6">
      <div className="bal-screen-head no-print mb-3 flex flex-wrap items-end gap-3">
        <h1 className="mr-auto text-xl font-semibold">Line balancing</h1>
        <label className="text-xs text-gray-600">Line
          <select className={sel + " block"} value={lineId} onChange={(e) => setLineId(e.target.value)}>
            {cfg.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-600">Date
          <input className={sel + " block"} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="text-xs text-gray-600">Garment
          <select className={sel + " block"} value={garment} onChange={(e) => setGarment(e.target.value)}>
            <option value="">From the saved balance</option>
            {ref.garments.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </label>
        <Link href="/setup" className="pb-1 text-sm underline">Back to Line setup</Link>
      </div>
      {lineId ? <BalancePanel lineId={lineId} date={date} garmentRefId={garment || undefined} /> : null}
    </div>
  );
}
