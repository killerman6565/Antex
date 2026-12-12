import { FileText, ClipboardList, Truck, Building2, Gauge } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /purchasing (the module is mounted as a nested route).
export const PURCHASING_HUBS: OmHub[] = [
  { key: "pos", label: "Purchase orders", icon: FileText, href: "/", also: ["/pos/new"] },
  { key: "requirements", label: "Requirements", icon: ClipboardList, href: "/requirements" },
  { key: "asns", label: "Deliveries booked (ASN)", icon: Truck, href: "/asns" },
  { key: "vendors", label: "Vendors", icon: Building2, href: "/vendors" },
  { key: "scorecard", label: "Vendor scorecard", icon: Gauge, href: "/scorecard" },
];
