import { Shirt, ListChecks, Ruler } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /styles (the module is mounted as a nested route).
export const STYLES_HUBS: OmHub[] = [
  { key: "styles", label: "Styles", icon: Shirt, href: "/", also: ["/new"] },
  { key: "range", label: "Range plan", icon: ListChecks, href: "/range" },
  { key: "organisation", label: "Seasons, sizes and lists", icon: Ruler, href: "/organisation" },
];
