import { Sun, Activity, AlertTriangle, ClipboardList, SlidersHorizontal, Sparkles, Zap, ClipboardPen } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /mgmt (the module is mounted as a nested route).
export const MGMT_HUBS: OmHub[] = [
  { key: "health", label: "Health check", icon: Activity, href: "/" },
  { key: "today", label: "Today by role", icon: Sun, href: "/today" },
  {
    key: "reviews", label: "Reviews", icon: ClipboardList,
    items: [
      { href: "/review", label: "Weekly review", icon: ClipboardList },
      { href: "/risk", label: "Jobs at risk", icon: AlertTriangle },
    ],
  },
  {
    key: "utilities", label: "Utilities", icon: Zap, also: ["/utilities"],
    items: [
      { href: "/utilities", label: "Utilities and carbon", icon: Zap },
      { href: "/utilities/capture", label: "Enter readings and waste", icon: ClipboardPen },
    ],
  },
  { key: "assistant", label: "AI assistant", icon: Sparkles, href: "/assistant", adminOnly: true },
  { key: "thresholds", label: "Thresholds", icon: SlidersHorizontal, href: "/thresholds" },
];
