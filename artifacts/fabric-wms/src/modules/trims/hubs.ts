import { Package, PackagePlus, ClipboardList, AlertTriangle, Tag, Tablet } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /trims (the module is mounted as a nested route).
export const TRIMS_HUBS: OmHub[] = [
  { key: "stock", label: "Trims stock", icon: Package, href: "/" },
  { key: "receive", label: "Receive", icon: PackagePlus, href: "/receive" },
  { key: "requisitions", label: "Requisitions and issue", icon: ClipboardList, href: "/requisitions" },
  { key: "shortages", label: "Shortages", icon: AlertTriangle, href: "/shortages" },
  { key: "items", label: "Trim items", icon: Tag, href: "/items" },
  { key: "tablet", label: "Trims tablet", icon: Tablet, href: "~/kiosk?kind=trims" },
];
