import { omFetch } from "@/modules/om/lib/omFetch";
import { useQuery } from "@tanstack/react-query";
import { withTemplate, setCpExtras, type ConfigStep, type CpExtras } from "@/modules/om/lib/criticalPath";

export type CfgItem = { id: number; name: string; active: boolean };
export type AppSettings = { lateReasons?: string[]; sealLateReasons: string[]; readinessItems: string[]; inFullTolerancePct: number; resubmitLeadDays?: Record<string, number>; lossReasons?: Record<string, string[]>; commonLossReasons?: string[] };
export type AppConfig = { steps: ConfigStep[]; customers: CfgItem[]; lines: CfgItem[]; garments?: string[]; settings: AppSettings; versions?: Record<string, ConfigStep[]>; orderVersion?: Record<string, number> };

/** The critical path template an order follows: its own earlier copy if the template was changed after it was created, otherwise the current one. */
export function orderConfigSteps(cfg: AppConfig | undefined, orderId: string): ConfigStep[] | null {
  if (!cfg) return null;
  const v = cfg.orderVersion?.[orderId];
  // The category template and each step's owner and calendar are applied here, so every screen that builds a job's steps gets them.
  return withTemplate((v != null && cfg.versions?.[String(v)]) || cfg.steps, orderId);
}

export const CONFIG_KEY = ["/api/config"];

export function useConfig() {
  return useQuery<AppConfig>({
    queryKey: CONFIG_KEY,
    queryFn: async () => {
      const r = await omFetch("/api/config", { credentials: "include" });
      if (!r.ok) throw new Error("Failed to load settings");
      // Calendars, templates per category and step owners. Without them the schedule is the plain calendar-day one.
      try {
        const x = await omFetch("/api/cp-extras", { credentials: "include" });
        if (x.ok) setCpExtras((await x.json()) as CpExtras);
      } catch { /* keep the plain schedule */ }
      return r.json();
    },
    staleTime: 60000,
  });
}

/** Lead time in days of an added resubmission step for a stage (Fit or PPS), set in the Control Panel. */
export function resubmitLead(cfg: AppConfig | undefined, stem: string): number {
  const v = cfg?.settings.resubmitLeadDays?.[stem];
  return typeof v === "number" ? v : stem.toLowerCase() === "pps" ? 14 : 12;
}
