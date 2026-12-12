import { LayoutDashboard, ListChecks, Footprints, Lightbulb, Target, ShieldAlert, Syringe } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /daily (the module is mounted as a nested route). Waste in rand is a rand figure, so its link is in Invoicing, Costs and cash
// (the page itself is still /daily/waste).
export const DAILY_HUBS: OmHub[] = [
  { key: "boards", label: "Meeting boards", icon: LayoutDashboard, href: "/" },
  {
    key: "routines", label: "Routines", icon: ListChecks, also: ["/waste"],
    items: [
      { href: "/standard", label: "Standard work", icon: ListChecks },
      { href: "/walk", label: "Floor walk", icon: Footprints },
      { href: "/needles", label: "Needle control", icon: Syringe },
    ],
  },
  {
    key: "improvement", label: "Improvement", icon: Target,
    items: [
      { href: "/improve", label: "Improvement register", icon: Target },
      { href: "/ideas", label: "Ideas", icon: Lightbulb },
    ],
  },
  { key: "safety", label: "Safety", icon: ShieldAlert, href: "/safety" },
];
