// Roles and what each may do. Clerk still decides who someone is and whether they are an administrator; these roles (stored in
// user_roles) decide what a non-administrator may open and change. An administrator may do everything.
//
// A permission is a plain string. Each module has <module>.view and <module>.edit; a few actions have their own.
export const MODULES = ["mgmt", "styles", "sales", "jobs", "purchasing", "materials", "trims", "cutting", "production", "quality", "maintenance", "fg", "finance", "reports", "people", "ax"] as const;

export const ROLES = [
  "admin", "management", "planner", "merchandiser", "designer", "buyer", "stores", "trims", "cutting", "supervisor",
  "quality", "mechanic", "warehouse", "sales", "finance", "viewer", "operator", "back_office", "packer",
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrator", management: "Management", planner: "Planner", merchandiser: "Merchandiser", designer: "Designer", buyer: "Buyer",
  stores: "Fabric stores", trims: "Trims store", cutting: "Cutting room", supervisor: "Line supervisor", quality: "Quality", mechanic: "Mechanic",
  warehouse: "Finished goods and despatch", sales: "Sales", finance: "Finance", viewer: "Viewer", operator: "Tablet at a station", back_office: "Back office (orders, planning view)", packer: "Packing station",
};

// Actions that are not just view or edit of a module.
export const SPECIAL = ["po.approve", "stock.adjust", "cut.issue", "bundle.scan", "quality.inspect", "fg.ship", "jobs.move", "invoice.issue", "invoice.match", "finance.view", "admin.users", "production.enter", "calls.view", "calls.raise", "calls.work", "ax.money"] as const;

const view = (...m: string[]) => m.map((x) => x + ".view");
const edit = (...m: string[]) => m.flatMap((x) => [x + ".view", x + ".edit"]);
const everyView = MODULES.filter((m) => m !== "finance").map((m) => m + ".view");

const MAP: Record<Role, string[]> = {
  admin: ["*"],
  management: [...MODULES.map((m) => m + ".view"), "finance.view"],
  planner: [...edit("jobs", "production"), ...view("styles", "sales", "cutting", "materials", "purchasing", "reports", "people", "mgmt")],
  merchandiser: [...edit("jobs", "sales"), ...view("styles", "purchasing", "materials", "fg", "reports")],
  designer: [...edit("styles"), ...view("sales", "jobs")],
  buyer: [...edit("purchasing"), ...view("materials", "trims", "jobs", "styles", "reports")],
  stores: [...edit("materials"), ...view("trims", "purchasing", "cutting", "jobs"), "stock.adjust"],
  trims: [...edit("trims"), ...view("materials", "cutting", "purchasing")],
  cutting: [...edit("cutting"), ...view("materials", "trims", "jobs", "production"), "cut.issue", "bundle.scan"],
  supervisor: [...edit("production", "people"), ...view("quality", "maintenance", "jobs"), "bundle.scan", "production.enter"],
  quality: [...edit("quality"), ...view("production", "jobs", "cutting", "fg"), "quality.inspect"],
  mechanic: [...edit("maintenance"), ...view("production")],
  warehouse: [...edit("fg"), ...view("sales", "jobs", "materials"), "fg.ship"],
  sales: [...edit("sales"), ...view("fg", "jobs", "styles")],
  finance: [...edit("finance"), ...view("purchasing", "sales", "materials", "jobs", "reports", "fg"), "finance.view", "invoice.issue", "invoice.match", "po.approve", "stock.adjust"],
  viewer: everyView,
  operator: ["bundle.scan", "production.enter", "ax.view", "ax.floor"],
  back_office: [...edit("ax"), ...view("reports", "people"), "ax.plan", "ax.stock"],
  packer: [...view("ax"), "ax.pack", "ax.floor"],
};

// Moving a card on the value chain board dates the critical path steps it passes: the people who do the work move their own jobs.
for (const r of ["planner", "merchandiser", "buyer", "stores", "trims", "cutting", "supervisor", "quality", "warehouse"] as Role[]) MAP[r].push("jobs.move");

// Antex: every working role may open the Antex apps; who may change what is by action. ax.plan = move jobs on a board, ax.floor = the tablet, ax.pack = packing and labels,
// ax.stock = raw materials, finished stock and dispatch, ax.admin = masters. An administrator has all of them.
for (const r of ["planner", "supervisor", "stores", "warehouse", "management", "viewer", "merchandiser", "sales"] as Role[]) { if (!MAP[r].includes("ax.view")) MAP[r].push("ax.view"); }
for (const r of ["planner", "supervisor"] as Role[]) MAP[r].push("ax.edit", "ax.plan");
for (const r of ["supervisor", "stores", "warehouse"] as Role[]) MAP[r].push("ax.pack", "ax.floor");
for (const r of ["stores", "warehouse", "supervisor", "planner"] as Role[]) MAP[r].push("ax.stock");
MAP.management.push("ax.admin");
// Prices, costs and margins. Not for the floor: a tablet, the packing station, stores, despatch and view-only never receive them (ax/money.ts).
for (const r of ["management", "planner", "supervisor", "back_office", "sales", "merchandiser", "finance"] as Role[]) MAP[r].push("ax.money");

// Calls (round 3): anyone may see and raise one; everyone except a viewer and a tablet at a station may acknowledge and close the ones that are theirs; a viewer only looks.
for (const r of ROLES) {
  if (r === "admin") continue;
  if (r === "operator") MAP[r].push("calls.raise");
  else if (r === "viewer") MAP[r].push("calls.view");
  else MAP[r].push("calls.view", "calls.raise", "calls.work");
}

/** Every permission string the given roles carry. An administrator carries "*". */
export function permsForRoles(roles: string[]): string[] {
  const out = new Set<string>();
  for (const r of roles) for (const p of MAP[r as Role] || []) out.add(p);
  return Array.from(out).sort();
}

/** True when perms holds the permission, "*", or "<area>.*". */
export function hasPerm(perms: string[], perm: string): boolean {
  if (perms.includes("*") || perms.includes(perm)) return true;
  const area = perm.split(".")[0];
  return perms.includes(area + ".*");
}

export const isRole = (r: string): r is Role => (ROLES as readonly string[]).includes(r);
