import { FileBarChart, Lightbulb, Table2, Printer } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /reports (the module is mounted as a nested route).
export const REPORTS_HUBS: OmHub[] = [
  { key: "all", label: "All reports", icon: Table2, href: "/" },
  { key: "standard", label: "Standard reports", icon: FileBarChart, href: "/?group=standard" },
  { key: "paper", label: "Paper register", icon: Printer, href: "/paper" },
  { key: "insight", label: "Insight reports", icon: Lightbulb, href: "/?group=insight" },
];
