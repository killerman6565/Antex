import { Users, FileText, Tag, BarChart3, ShoppingBag, Link2, Globe } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /sales (the module is mounted as a nested route).
// Costing proposals are made in Costing; Sales lists them with their sales status.
export const SALES_HUBS: OmHub[] = [
  { key: "order-book", label: "Order book", icon: BarChart3, href: "/" },
  {
    key: "orders", label: "Orders", icon: ShoppingBag,
    items: [
      { href: "/orders", label: "Sales orders", icon: ShoppingBag },
      { href: "/proposals", label: "Enquiries and proposals", icon: FileText },
      { href: "/price-lists", label: "Price lists", icon: Tag },
    ],
  },
  {
    key: "customers", label: "Customers", icon: Users,
    items: [
      { href: "/customers", label: "Customers", icon: Users },
      { href: "/codes", label: "Customer codes", icon: Link2 },
      { href: "/portal", label: "Customer portal", icon: Globe },
    ],
  },
];
