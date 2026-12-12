import { GanttChart, Gauge, Route, ShieldAlert, Shuffle, CalendarRange, LineChart, PieChart, Radar, Workflow, Boxes, Layers, AlertTriangle } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /planning (the module is mounted as a nested route); "~" paths leave the module.
// Only the board and the things you plan with are tabs of their own; the rest sit under Capacity, Demand and Review.
export const PLANNING_HUBS: OmHub[] = [
  { key: "board", label: "Planning board", icon: GanttChart, href: "/" },
  {
    key: "plan", label: "Plan", icon: Workflow, also: ["/chain"],
    items: [
      { href: "/chain", label: "Job flow", icon: Workflow },
      { href: "~/om/critical-path", label: "Critical path", icon: Route },
      { href: "~/robot/line-changes", label: "Line changes", icon: Shuffle },
      { href: "~/robot/changeover", label: "Changeover readiness", icon: ShieldAlert },
      { href: "~/robot/flow", label: "Work in progress", icon: Boxes },
    ],
  },
  {
    key: "capacity", label: "Capacity", icon: Gauge, also: ["/load"],
    items: [
      { href: "/load", label: "Load against capacity", icon: Gauge },
      { href: "~/om/capacity", label: "Monthly capacity", icon: Layers },
    ],
  },
  {
    key: "demand", label: "Demand", icon: CalendarRange,
    items: [
      { href: "/sop", label: "Sales and operations", icon: CalendarRange },
      { href: "/projections", label: "Customer projections", icon: Radar },
      { href: "/style-mix", label: "Runners and strangers", icon: PieChart },
    ],
  },
  {
    key: "review", label: "Review", icon: LineChart, also: ["/penalties"],
    items: [
      { href: "~/om/jobs-at-risk", label: "Jobs at risk", icon: AlertTriangle },
      { href: "/plan-actual", label: "Plan against actual", icon: LineChart },
    ],
  },
];
