// The menu, as data: the top bar, the phone menu sheet and the Ctrl K finder all read this one list.
export type NavItem = { to: string; label: string; match: RegExp; words?: string; money?: boolean };
export type NavGroup = { key: string; label: string; items: NavItem[]; admin?: boolean };

export const GROUPS: NavGroup[] = [
  { key: "today", label: "Overview", items: [{ to: "/", label: "Overview", match: /^\/$/, words: "home dashboard" },
    { to: "/dash/management", label: "Management", match: /^\/dash\/management/, words: "management dashboard department overview kpi" }] },
  { key: "orders", label: "Orders", items: [
    { to: "/dash/orders", label: "Dashboard", match: /^\/dash\/orders/, words: "dashboard kpi insight overview orders late due customers" },
    { to: "/orders", label: "Orders", match: /^\/orders(\/(?!new)|$)/, words: "customer po order list" },
    { to: "/inbox", label: "Inbox", match: /^\/inbox/, words: "email requests order inbox" },
    { to: "/orders/new", label: "New order", match: /^\/orders\/new/, words: "add create repeat order" }] },
  { key: "planning", label: "Production planning", items: [
    { to: "/planning", label: "Production planning", match: /^\/planning/, words: "gantt plan schedule board jobs draft" },
    { to: "/dash/planning", label: "Dashboard", match: /^\/dash\/planning/, words: "dashboard kpi insight load capacity" }] },
  { key: "floor", label: "Shop floor", items: [
    { to: "/morning", label: "Morning check", match: /^\/morning/, words: "supervisor today late idle absent breakdown changeover" },
    { to: "/dash/floor", label: "Dashboard", match: /^\/dash\/floor/, words: "dashboard kpi insight overview machines running stops uptime floor" },
    { to: "/care", label: "Care", match: /^\/care\/(?!calls)|^\/care$/, words: "maintenance breakdown service machine" },
    { to: "/care/calls", label: "Calls", match: /^\/care\/calls/, words: "help call alert escalate" },
    { to: "/workshop", label: "Workshop tablet", match: /^\/workshop/, words: "maintenance breakdown service tablet workshop engineer" },
    { to: "/tablet", label: "Tablet", match: /^\/tablet/, words: "operator machine start stop clock" },
    { to: "/tv", label: "Floor screen", match: /^\/tv/, words: "tv wall screen" }] },
  { key: "quality", label: "Quality", items: [
    { to: "/dash/quality", label: "Dashboard", match: /^\/dash\/quality/, words: "dashboard kpi insight overview quality rejects holds ncr" },
    { to: "/quality", label: "Quality", match: /^\/quality/, words: "hold reject check ncr complaint" },
    { to: "/trace", label: "Trace", match: /^\/trace/, words: "trace label lot batch recall" }] },
  { key: "stock", label: "Stores and despatch", items: [
    { to: "/dash/stock", label: "Dashboard", match: /^\/dash\/stock/, words: "dashboard kpi insight overview stock yarn finished despatch dispatch" },
    { to: "/packing", label: "Packing", match: /^\/packing/, words: "pack label scale weigh print" },
    { to: "/stock", label: "Finished stock", match: /^\/stock/, words: "finished goods boxes customer stock" },
    { to: "/materials", label: "Raw materials", match: /^\/materials/, words: "yarn spandex rubber thread kg receive issue" },
    { to: "/purchasing", label: "Purchasing", match: /^\/purchasing/, words: "buy supplier purchase order reorder" },
    { to: "/dispatch", label: "Despatch", match: /^\/dispatch/, words: "dispatch despatch delivery note courier waybill ship" }] },
  { key: "money", label: "Performance", items: [
    { to: "/dash/money", label: "Dashboard", match: /^\/dash\/money/, words: "dashboard kpi insight overview performance cost minute rate efficiency" },
    { to: "/costing", label: "Costing", money: true, match: /^\/costing/, words: "cost minute rate price margin" },
    { to: "/reports", label: "Reports", match: /^\/reports/, words: "uptime lost time rejects overproduction report" },
    { to: "/weekly", label: "Weekly sheet", match: /^\/weekly/, words: "weekly friday print sheet uptime rejects waste packers capacity" }] },
  { key: "people", label: "People", items: [
    { to: "/dash/people", label: "Dashboard", match: /^\/dash\/people/, words: "dashboard kpi insight overview people attendance skills operators" },
    { to: "/people", label: "People", match: /^\/people/, words: "operators clock pin skills attendance roster" },
    { to: "/shift", label: "Shift report", match: /^\/shift/, words: "end of shift huddle stand-up handover" }] },
  { key: "masters", label: "Settings", admin: true, items: [
    { to: "/masters", label: "Settings", match: /^\/masters/, words: "products machines departments settings" },
    { to: "/admin", label: "Backups and history", match: /^\/admin/, words: "backup restore audit history download" }] },
];

/** The menu this person gets: Settings for administrators, money pages for those who may see money. */
export const menuFor = (isAdmin: boolean, money: boolean): NavGroup[] => GROUPS.filter((g) => !g.admin || isAdmin).map((g) => ({ ...g, items: g.items.filter((i) => !i.money || money) }));

/** The five on the phone's bottom bar; the sixth button opens the full menu. */
export const PHONE_BAR = [
  { to: "/", label: "Overview", match: /^\/$/ }, { to: "/orders", label: "Orders", match: /^\/orders|^\/inbox/ },
  { to: "/planning", label: "Planning", match: /^\/planning/ }, { to: "/packing", label: "Packing", match: /^\/packing/ },
];
