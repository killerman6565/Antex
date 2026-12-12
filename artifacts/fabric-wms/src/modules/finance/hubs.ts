import { Gauge, LayoutDashboard, FileText, Inbox, ShieldCheck, Wallet, TrendingUp, TrendingDown, Scissors, FileDown, Calculator, Repeat, Scale, Receipt, Recycle, Boxes } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /finance (the module is mounted as a nested route); "~" paths leave the module.
// Every page that is about rand value lives here: money in, money out, what a job really cost, and cash.
export const FINANCE_HUBS: OmHub[] = [
  { key: "overview", label: "Overview", icon: LayoutDashboard, href: "/" },
  {
    key: "in", label: "Money in", icon: FileText, also: ["/invoices"],
    items: [
      { href: "/invoices", label: "Invoices out", icon: FileText },
      { href: "/jobs-money", label: "Jobs and money", icon: Receipt },
      { href: "/ar", label: "Receivables", icon: TrendingUp },
    ],
  },
  {
    key: "out", label: "Money out", icon: Inbox, also: ["/bills"],
    items: [
      { href: "/bills", label: "Bills in", icon: Inbox },
      { href: "/match", label: "Match and approve", icon: ShieldCheck },
      { href: "/ap", label: "Payables", icon: TrendingDown },
      { href: "/cmt", label: "CMT contractors", icon: Scissors },
    ],
  },
  {
    key: "costs", label: "Costs and cash", icon: Calculator,
    items: [
      { href: "/minute-rate", label: "Factory minute rate", icon: Gauge },
      { href: "/aftercost", label: "After-costing", icon: Calculator },
      { href: "/cash", label: "Cash cycle", icon: Repeat },
      { href: "/sourcing", label: "Sourcing comparison", icon: Scale },
      { href: "~/planning/penalties", label: "Customer penalties", icon: Receipt },
      { href: "~/daily/waste", label: "Waste in rand", icon: Recycle },
      { href: "~/valuation", label: "Stock valuation", icon: Boxes },
    ],
  },
  {
    key: "pay", label: "Payments and export", icon: Wallet, also: ["/payments"],
    items: [
      { href: "/payments", label: "Payments", icon: Wallet },
      { href: "/export", label: "Accounting export", icon: FileDown },
    ],
  },
];
