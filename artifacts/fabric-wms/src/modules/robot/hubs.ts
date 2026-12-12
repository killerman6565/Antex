import { Tablet, ClipboardCheck, Sunrise, Tv, History, Timer, SlidersHorizontal, ClipboardList, BarChart3, Grid3x3, CalendarRange, Users, ListChecks, FileText, Sparkles, Lightbulb, Gauge, Shuffle, ClipboardPen, Boxes } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /robot (the module is mounted as a nested route).
// Enter scores is a button on the Board, so it has no menu entry of its own (the page is still /entry).
export const ROBOT_HUBS: OmHub[] = [
  { key: "board", label: "Board", icon: Tv, href: "/", also: ["/entry"] },
  // Cut orders split into numbered bundles by size, with tickets to print and scanning on and off the line (BMA demo)
  { key: "bundles", label: "Bundles", icon: Boxes, href: "/bundles" },
  {
    key: "results", label: "Results", icon: BarChart3,
    items: [
      { href: "/dashboard", label: "Dashboard", icon: BarChart3 },
      { href: "/history", label: "History", icon: History },
    ],
  },
  {
    key: "planning", label: "The day", icon: CalendarRange, also: ["/balance", "/setup", "/rollcall", "/factory"],
    // The day in the order it happens. The morning plan walks through line setup, roll call and factory balance itself, so those are not
    // listed here (their pages are still there, reached from the morning plan). Line changes, changeover readiness and work in progress are
    // planning pages and are under Planning board, Plan.
    items: [
      { href: "/morning", label: "Start your lines", icon: Sunrise },
      { href: "/huddle", label: "Huddle (morning meeting)", icon: Users },
      { href: "/plan", label: "Order plan", icon: CalendarRange },
      { href: "/end-of-shift", label: "End of shift", icon: ClipboardPen },
      { href: "/quick", label: "Capture from paper", icon: ClipboardPen },
    ],
  },
  {
    key: "people", label: "Skills and takt", icon: Gauge,
    items: [
      { href: "/skills", label: "Skills matrix", icon: Grid3x3 },
      { href: "/line-balance", label: "Line balance", icon: Shuffle },
      { href: "/takt", label: "Takt times", icon: Timer },
    ],
  },
  {
    key: "improve", label: "Improvement", icon: Lightbulb,
    items: [
      { href: "/actions", label: "Actions and ideas", icon: ListChecks },
      { href: "/a3", label: "A3 reports", icon: FileText },
      { href: "/s5", label: "5S audit", icon: Sparkles },
    ],
  },
  // The tablet for a line: big picture buttons, one screen, nothing to type (see the kiosk module).
  { key: "tablet", label: "Tablet", icon: Tablet, href: "~/kiosk?kind=line" },
  // The robot settings live in the central Settings page (~ means from the site root).
  { key: "settings", label: "Settings", icon: SlidersHorizontal, href: "~/settings#robot", adminOnly: true },
];
