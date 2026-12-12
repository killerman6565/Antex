import type { ComponentType } from "react";
import { GanttChart, ClipboardList, Package, Calculator, Gauge, Shirt, Handshake, Users, ShoppingCart, Tags, Scissors, ShieldCheck, Wrench, Boxes, Receipt, FileBarChart, Activity, Bell, Target } from "lucide-react";

export type ModuleIcon = ComponentType<{ size?: number; strokeWidth?: number }>;

export type ModuleDef = {
  key: string;
  label: string;
  short: string;
  base: string;
  icon: ModuleIcon;
  // Only administrators see it (the left menu, the home grid and the find-a-page box hide it from everyone else).
  adminOnly?: boolean;
  // Reserved for module roles. Missing or empty means every signed-in user.
  roles?: string[];
  // The department group the module belongs to (see DEPT_GROUPS): the left menu and the "All apps" grid are laid out by department.
  dept: "overview" | "commercial" | "planning" | "stores" | "factory" | "despatch";
};

export const MODULES: ModuleDef[] = [
  { key: "mgmt", label: "Management", short: "Manage", base: "/mgmt", icon: Activity, roles: ["management"], dept: "overview" },
  { key: "daily", label: "Daily management", short: "Daily", base: "/daily", icon: Target, dept: "factory" },
  { key: "calls", label: "Calls", short: "Calls", base: "/calls", icon: Bell, dept: "factory" },
  { key: "reports", label: "Reports", short: "Reports", base: "/reports", icon: FileBarChart, roles: ["management", "planner", "merchandiser", "buyer", "finance", "quality", "supervisor", "stores"], dept: "overview" },
  { key: "sales", label: "Sales", short: "Sales", base: "/sales", icon: Handshake, roles: ["sales", "merchandiser", "management", "finance"], dept: "commercial" },
  { key: "styles", label: "Styles", short: "Styles", base: "/styles", icon: Shirt, roles: ["designer", "merchandiser", "management", "planner"], dept: "commercial" },
  { key: "costing", label: "Costing", short: "Costing", base: "/costing", icon: Calculator, roles: ["merchandiser", "sales", "management", "finance"], dept: "commercial" },
  { key: "om", label: "Order Management", short: "Orders", base: "/om", icon: ClipboardList, roles: ["planner", "merchandiser", "management", "sales", "buyer", "supervisor"], dept: "planning" },
  { key: "planning", label: "Planning board", short: "Planning", base: "/planning", icon: GanttChart, roles: ["planner", "merchandiser", "management", "supervisor"], dept: "planning" },
  { key: "purchasing", label: "Purchasing", short: "Buying", base: "/purchasing", icon: ShoppingCart, roles: ["buyer", "merchandiser", "management", "finance", "stores"], dept: "planning" },
  { key: "mms", label: "Fabric store", short: "Fabric", base: "/mms", icon: Package, roles: ["stores", "buyer", "management", "trims", "cutting"], dept: "stores" },
  { key: "trims", label: "Trims", short: "Trims", base: "/trims", icon: Tags, roles: ["trims", "stores", "cutting", "management"], dept: "stores" },
  { key: "cutting", label: "Cutting", short: "Cutting", base: "/cutting", icon: Scissors, roles: ["cutting", "planner", "management"], dept: "factory" },
  { key: "robot", label: "Production", short: "Production", base: "/robot", icon: Gauge, roles: ["supervisor", "planner", "management", "quality", "mechanic"], dept: "factory" },
  { key: "quality", label: "Quality", short: "Quality", base: "/quality", icon: ShieldCheck, roles: ["quality", "supervisor", "management"], dept: "factory" },
  { key: "maintenance", label: "Maintenance", short: "Repairs", base: "/maintenance", icon: Wrench, roles: ["mechanic", "supervisor", "management"], dept: "factory" },
  { key: "people", label: "People", short: "People", base: "/people", icon: Users, roles: ["supervisor", "management", "planner"], dept: "factory" },
  { key: "fg", label: "Product stock", short: "Product stock", base: "/fg", icon: Boxes, roles: ["warehouse", "sales", "management", "finance"], dept: "despatch" },
  { key: "finance", label: "Invoicing", short: "Invoicing", base: "/finance", icon: Receipt, roles: ["finance", "management"], dept: "despatch" },
];

// Where "/" sends people. Change to "/om" once Order Management is merged (Phase 2).
export const DEFAULT_MODULE_PATH = "/mms";

// The modules a person sees: an administrator (and everyone in the demo) sees all of them; someone with roles sees the modules those roles are listed on, plus any module that lists no roles.
// A person with no roles yet sees everything, so a new sign-in is never locked out before an administrator has given them a role.
export function visibleModules(all: ModuleDef[], isAdmin: boolean, myRoles: string[]): ModuleDef[] {
  if (isAdmin) return all;
  const open = all.filter((m) => !m.adminOnly);
  if (myRoles.length === 0) return open;
  return open.filter((m) => !m.roles || m.roles.length === 0 || m.roles.some((r) => myRoles.includes(r)));
}
// The departments, in the order they appear in the left menu and on the home grid. A garment moves through them roughly in this order.
export const DEPT_GROUPS: { key: ModuleDef["dept"]; label: string; hint: string }[] = [
  { key: "overview", label: "Overview", hint: "See how the factory is doing" },
  { key: "commercial", label: "Commercial", hint: "Customers, styles, prices" },
  { key: "planning", label: "Planning and buying", hint: "What to make, when, and what to buy" },
  { key: "stores", label: "Stores", hint: "Fabric and trims in" },
  { key: "factory", label: "Factory", hint: "Cut, sew, check, repair, people" },
  { key: "despatch", label: "Despatch and money", hint: "Product out, invoices" },
];
