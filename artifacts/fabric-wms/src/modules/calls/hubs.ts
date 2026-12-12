import { Bell, ListChecks, Timer, SlidersHorizontal } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /calls (the module is mounted as a nested route).
export const CALLS_HUBS: OmHub[] = [
  { key: "inbox", label: "Calls", icon: Bell, href: "/" },
  { key: "actions", label: "Everything to do", icon: ListChecks, href: "/actions" },
  { key: "report", label: "Response times", icon: Timer, href: "/report" },
  { key: "types", label: "Call types", icon: SlidersHorizontal, href: "/types" },
];
