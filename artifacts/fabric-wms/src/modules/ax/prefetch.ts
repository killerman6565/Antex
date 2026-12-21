// Every page of the Antex app is its own small file, fetched the first time it is opened. Pointing at a menu link, tabbing to it or touching it fetches that page's file
// at once, so the click finds it already there. Nothing is fetched in the background, and nothing on a phone set to save data, on a 2G link or when offline.
// Calling import() again for a file already fetched is free, so this keeps no list of what was done.
const WARM: Array<[RegExp, () => Promise<unknown>]> = [
  [/^\/$/, () => import("./pages/Home")], [/^\/dash\//, () => import("./dash/Dashboards")], [/^\/inbox/, () => import("./pages/Inbox")],
  [/^\/orders\/new/, () => import("./pages/OrderNew")], [/^\/orders\/./, () => import("./pages/OrderDetail")], [/^\/orders/, () => import("./pages/Orders")],
  [/^\/planning/, () => import("./pages/Planning")], [/^\/tablet/, () => import("./pages/Tablet")], [/^\/workshop/, () => import("./pages/Workshop")], [/^\/tv/, () => import("./pages/Tv")],
  [/^\/packing/, () => import("./pages/Packing")], [/^\/stock/, () => import("./pages/Stock")], [/^\/dispatch/, () => import("./pages/Dispatch")], [/^\/materials/, () => import("./pages/Materials")],
  [/^\/reports/, () => import("./pages/Reports")], [/^\/masters/, () => import("./pages/Masters")], [/^\/people/, () => import("./pages/People")], [/^\/shift/, () => import("./pages/Shift")],
  [/^\/costing/, () => import("./pages/Costing")], [/^\/purchasing/, () => import("./pages/Purchasing")], [/^\/care/, () => import("./pages/Care")], [/^\/trace/, () => import("./pages/Trace")],
  [/^\/quality/, () => import("./pages/Quality")],
];

export function warmPage(path: string) {
  if (navigator.onLine === false) return;
  const conn = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (conn && (conn.saveData || /(^|-)2g$/.test(String(conn.effectiveType || "")))) return;
  const hit = WARM.find(([re]) => re.test(path));
  if (hit) hit[1]().catch(() => undefined);
}

/** For an event handler on a container: finds the link under the pointer or the focus and warms its page. */
export function warmFromEvent(e: { target: EventTarget | null }) {
  const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!a || a.target === "_blank") return;
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const p = a.getAttribute("href") || "";
  if (/^[a-z]+:/i.test(p)) return;
  warmPage(base && p.startsWith(base) ? p.slice(base.length) || "/" : p);
}
