import { visibleInterval } from "@/lib/visibleInterval";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { Config } from "../lib/calc";
import { LossesSection } from "./LossesSection";

// OEE, lost time and quality for today, on the production board (not the TV view). The same section as on the dashboard, for the one day.
// It refreshes with the board.
export function TodayOee({ cfg, day }: { cfg: Config; day: string }) {
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => {
    let live = true;
    const load = () =>
      api<{ rows: any[] }>("/ext/dash?from=" + day + "&to=" + day)
        .then((d) => { if (live) setRows(d.rows); })
        .catch(() => undefined);
    load();
    const t = visibleInterval(load, 60000);
    return () => { live = false; window.clearInterval(t); };
  }, [day]);
  const lineName = (id: string) => (cfg.lines.find((l) => l.id === id) || { name: id }).name;
  return <LossesSection cfg={cfg} rows={rows} from={day} to={day} lineName={lineName} />;
}
