import { Tablet, Boxes, PackagePlus, ClipboardCheck, Truck, Undo2, SlidersHorizontal, BarChart3 } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /fg (the module is mounted as a nested route).
export const FG_HUBS: OmHub[] = [
  { key: "stock", label: "Stock", icon: Boxes, href: "/" },
  {
    key: "inout", label: "Receive and pick", icon: PackagePlus, also: ["/receipts", "/picks"],
    items: [
      { href: "/receipts", label: "Receive from the line", icon: PackagePlus },
      { href: "/picks", label: "Pick and pack", icon: ClipboardCheck },
    ],
  },
  {
    key: "out", label: "Shipments", icon: Truck, also: ["/shipments", "/returns"],
    items: [
      { href: "/shipments", label: "Shipments", icon: Truck },
      { href: "/returns", label: "Customer returns", icon: Undo2 },
    ],
  },
  { key: "tablet", label: "Gate tablet", icon: Tablet, href: "~/kiosk?kind=gate" },
  {
    key: "control", label: "Count and report", icon: BarChart3,
    items: [
      { href: "/adjust", label: "Count and move", icon: SlidersHorizontal },
      { href: "/report", label: "Report", icon: BarChart3 },
    ],
  },
];
