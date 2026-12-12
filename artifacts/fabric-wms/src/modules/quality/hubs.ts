import { Tablet, ShieldCheck, Layers, Ruler, ClipboardCheck, BarChart3, ListChecks, AlertTriangle, PackageCheck, Truck, Activity, RefreshCcw } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /quality (the module is mounted as a nested route). The inspection forms, the non-conformance register and the scorecard are in
// Order Management (they are the quality system); the links here open them.
export const QUALITY_HUBS: OmHub[] = [
  { key: "insights", label: "Quality insights", icon: BarChart3, href: "/" },
  {
    key: "checks", label: "Checks", icon: ClipboardCheck,
    items: [
      { href: "/bundles", label: "Defects on bundles", icon: Layers },
      { href: "/inline", label: "In-line defects", icon: Activity },
      { href: "/measurements", label: "Measurements", icon: Ruler },
      { href: "/aql", label: "AQL audits", icon: ClipboardCheck },
      { href: "/receiving", label: "Receiving checks", icon: PackageCheck },
    ],
  },
  {
    key: "followup", label: "Follow-up", icon: RefreshCcw,
    items: [
      { href: "/loop", label: "Closing the loop", icon: RefreshCcw },
      { href: "/suppliers", label: "Supplier quality", icon: Truck },
    ],
  },
  {
    key: "qms", label: "Quality system", icon: ShieldCheck,
    items: [
      { href: "~/om/quality/dashboard", label: "Quality dashboard", icon: BarChart3 },
      { href: "~/om/qms", label: "Inspections", icon: ListChecks },
      { href: "~/om/quality", label: "Non-conformances", icon: AlertTriangle },
    ],
  },
  { key: "tablet", label: "Quality tablet", icon: Tablet, href: "~/kiosk?kind=quality" },
];
