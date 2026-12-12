import { useEffect, useRef } from "react";
import { productionDay } from "@workspace/production-calc";
import { todayStr, type Config } from "./calc";

/** The production day right now: after midnight a night shift still belongs to the day it started (and for an hour after it ends, for End of shift). */
export function productionToday(cfg: Config | null | undefined, lineId = ""): string {
  const today = todayStr();
  if (!cfg || !cfg.shift) return today;
  const d = new Date();
  return productionDay(cfg.shift, today, d.getHours() * 60 + d.getMinutes(), lineId);
}

/** Once the settings have loaded, moves a page that opened on today's calendar date onto the production day (a no-op unless a night shift is running). */
export function useProductionDay(cfg: Config | null | undefined, date: string, setDate: (d: string) => void, enabled = true, lineId = "") {
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !cfg || !enabled) return;
    done.current = true;
    if (date !== todayStr()) return;
    const pd = productionToday(cfg, lineId);
    if (pd !== date) setDate(pd);
  }, [cfg]);
}
