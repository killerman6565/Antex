import { Tablet, Wrench, AlertOctagon, CalendarClock, BarChart3, HeartPulse, ListChecks } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /maintenance (the module is mounted as a nested route).
// Utilities are in Management (/mgmt/utilities); the old /maintenance/utilities addresses redirect there.
export const MAINTENANCE_HUBS: OmHub[] = [
  { key: "machines", label: "Machines", icon: Wrench, href: "/", also: [] },
  { key: "breakdowns", label: "Breakdowns", icon: AlertOctagon, href: "/breakdowns", also: [] },
  { key: "services", label: "Service schedule", icon: CalendarClock, href: "/services" },
  { key: "tablet", label: "Workshop tablet", icon: Tablet, href: "~/kiosk?kind=workshop" },
  {
    key: "care", label: "Asset care", icon: HeartPulse,
    items: [
      { href: "/care", label: "Asset care", icon: HeartPulse },
      { href: "/modes", label: "Failure modes", icon: ListChecks },
      { href: "/downtime", label: "Downtime dashboard", icon: BarChart3 },
    ],
  },
];
