import type { ComponentType } from "react";
import { QMS_ENABLED } from "@/lib/features";
import { ListChecks, LayoutDashboard, ListOrdered, ClipboardList, GitBranch, Scissors, Gauge, Route, AlertTriangle, ClipboardCheck, BarChart3, Truck, History, Database, SlidersHorizontal, ShieldCheck, ShieldAlert } from "lucide-react";

type Icon = ComponentType<{ size?: number; strokeWidth?: number }>;
type Leaf = { href: string; label: string; icon: Icon };
export type OmHub = { key: string; label: string; icon: Icon; href?: string; also?: string[]; items?: Leaf[]; adminOnly?: boolean };

// Paths are relative to /om (the module is mounted as a nested route).
// Orders and Critical Path are direct links. Adding an order is a button at the top of the Orders page.
export const OM_HUBS: OmHub[] = [
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboard, href: "/" },
  { key: "orders", label: "Jobs", icon: ListOrdered, href: "/orders", also: ["/orders/add"] },
  {
    key: "critical-path", label: "Critical Path", icon: Route, also: ["/critical-path"],
    items: [
      { href: "/critical-path", label: "Critical path", icon: Route },
      { href: "/job-steps", label: "Job steps", icon: ListChecks },
      { href: "/cp-reports", label: "Overdue and late reasons", icon: BarChart3 },
      { href: "/handovers", label: "Handover times", icon: GitBranch },
      { href: "/cp-setup", label: "Critical path setup", icon: SlidersHorizontal },
    ],
  },
  {
    key: "late", label: "Late and at risk", icon: AlertTriangle, also: ["/late-orders", "/jobs-at-risk"],
    items: [
      { href: "/late-orders", label: "Late jobs", icon: AlertTriangle },
      { href: "/jobs-at-risk", label: "Jobs at risk", icon: ShieldAlert },
    ],
  },
  {
    key: "planning", label: "Planning", icon: GitBranch,
    items: [
      { href: "/production-plan", label: "Production plan", icon: GitBranch },
      { href: "/cutting-plan", label: "Cutting Plan", icon: Scissors },
      { href: "/capacity", label: "Factory Capacity View", icon: Gauge },
      { href: "/pre-production", label: "Pre-Production", icon: ClipboardCheck },
      { href: "/forms", label: "Order forms", icon: ClipboardList },
    ],
  },
  {
    key: "quality", label: "Quality", icon: ShieldCheck,
    items: [
      { href: "/quality/dashboard", label: "Quality dashboard", icon: BarChart3 },
      ...(QMS_ENABLED ? [{ href: "/qms", label: "Inspections", icon: ClipboardCheck }] : []),
      { href: "/quality", label: "Quality records", icon: ShieldCheck },
    ],
  },
  {
    key: "insights", label: "Insights", icon: BarChart3,
    items: [
      { href: "/orders/summary", label: "Active Order Summary", icon: ClipboardList },
      { href: "/report/otif", label: "OTIF Report", icon: BarChart3 },
      { href: "/scorecard", label: "Supplier Scorecard", icon: Truck },
      { href: "/history", label: "Historical Performance", icon: History },
      { href: "/data", label: "Data", icon: Database },
    ],
  },
  {
    key: "control", label: "Settings", icon: SlidersHorizontal, adminOnly: true,
    items: [
      // The control panel lives in the central Settings page (~ means from the site root).
      { href: "~/settings#om", label: "Order Management settings", icon: SlidersHorizontal },
      { href: "/admin/restore", label: "Restore Data", icon: Database },
    ],
  },
];
