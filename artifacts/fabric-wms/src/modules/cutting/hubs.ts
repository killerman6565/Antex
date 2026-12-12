import { Activity, Scissors, LayoutList, Repeat, Hourglass, Gauge, Tablet } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /cutting (the module is mounted as a nested route).
export const CUTTING_HUBS: OmHub[] = [
  { key: "board", label: "Cutting board", icon: LayoutList, href: "/", also: [] },
  { key: "sheets", label: "Cut sheets", icon: Scissors, href: "/sheets" },
  { key: "recuts", label: "Recuts", icon: Repeat, href: "/recuts" },
  { key: "wip", label: "Bundles waiting", icon: Hourglass, href: "/wip" },
  { key: "flow", label: "Cutting flow", icon: Activity, href: "/flow" },
  { key: "tablet", label: "Tablet", icon: Tablet, href: "~/kiosk?kind=cutting" },
  { key: "utilisation", label: "Fabric utilisation", icon: Gauge, href: "/utilisation" },
];
