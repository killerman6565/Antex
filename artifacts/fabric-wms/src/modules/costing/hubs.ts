import { FileText, FilePlus, SlidersHorizontal, Boxes } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /costing (the module is mounted as a nested route).
export const COSTING_HUBS: OmHub[] = [
  { key: "proposals", label: "Proposals", icon: FileText, href: "/" },
  { key: "new", label: "New proposal", icon: FilePlus, href: "/new" },
  { key: "capacity", label: "Stock capacity", icon: Boxes, href: "/capacity" },
  // The factory settings live in the central Settings page (~ means from the site root).
  { key: "settings", label: "Settings", icon: SlidersHorizontal, href: "~/settings#costing", adminOnly: true },
];
