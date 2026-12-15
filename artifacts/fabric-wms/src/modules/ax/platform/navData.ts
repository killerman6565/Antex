// The menu, as data: the top bar, the phone menu sheet and the Ctrl K finder all read this one list.
export type NavItem = { to: string; label: string; match: RegExp; words?: string };
export type NavGroup = { key: string; label: string; items: NavItem[]; admin?: boolean };

export const GROUPS: NavGroup[] = [
  { key: "today", label: "Overview", items: [{ to: "/", label: "Overview", match: /^\/$/, words: "home dashboard" }] },
  { key: "orders", label: "Orders", items: [
    { to: "/orders", label: "Orders", match: /^\/orders(\/(?!new)|$)/, words: "customer po order list" },
    { to: "/inbox", label: "Inbox", match: /^\/inbox/, words: "email requests order inbox" },
    { to: "/orders/new", label: "New order", match: /^\/orders\/new/, words: "add create repeat order" }] },
  { key: "planning", label: "Production planning", items: [{ to: "/planning", label: "Production planning", match: /^\/planning/, words: "gantt plan schedule board jobs draft" }] },
  { key: "floor", label: "Shop floor", items: [
    { to: "/care", label: "Care", match: /^\/care\/(?!calls)|^\/care$/, words: "maintenance breakdown service machine" },
    { to: "/care/calls", label: "Calls", match: /^\/care\/calls/, words: "help call alert escalate" },
    { to: "/workshop", label: "Workshop tablet", match: /^\/workshop/, words: "maintenance breakdown service tablet workshop engineer" },
    { to: "/tablet", label: "Tablet", match: /^\/tablet/, words: "operator machine start stop clock" },
    { to: "/tv", label: "Floor screen", match: /^\/tv/, words: "tv wall screen" }] },
  { key: "quality", label: "Quality", items: [
    { to: "/quality", label: "Quality", match: /^\/quality/, words: "hold reject check ncr complaint" },
    { to: "/trace", label: "Trace", match: /^\/trace/, words: "trace label lot batch recall" }] },
  { key: "stock", label: "Stores and despatch", items: [
    { to: "/packing", label: "Packing", match: /^\/packing/, words: "pack label scale weigh print" },
    { to: "/stock", label: "Finished stock", match: /^\/stock/, words: "finished goods boxes customer stock" },
    { to: "/materials", label: "Raw materials", match: /^\/materials/, words: "yarn spandex rubber thread kg receive issue" },
    { to: "/purchasing", label: "Purchasing", match: /^\/purchasing/, words: "buy supplier purchase order reorder" },
    { to: "/dispatch", label: "Dispatch", match: /^\/dispatch/, words: "delivery note courier waybill ship" }] },
  { key: "money", label: "Performance and costing", items: [
    { to: "/costing", label: "Costing", match: /^\/costing/, words: "cost minute rate price margin" },
    { to: "/reports", label: "Reports", match: /^\/reports/, words: "uptime lost time rejects overproduction report" }] },
  { key: "people", label: "People", items: [
    { to: "/people", label: "People", match: /^\/people/, words: "operators clock pin skills attendance roster" },
    { to: "/shift", label: "Shift report", match: /^\/shift/, words: "end of shift huddle stand-up handover" }] },
  { key: "masters", label: "Settings", admin: true, items: [
    { to: "/masters", label: "Settings", match: /^\/masters/, words: "products machines departments settings" },
    { to: "/admin", label: "Backups and history", match: /^\/admin/, words: "backup restore audit history download" }] },
];

/** The five on the phone's bottom bar; the sixth button opens the full menu. */
export const PHONE_BAR = [
  { to: "/", label: "Overview", match: /^\/$/ }, { to: "/orders", label: "Orders", match: /^\/orders|^\/inbox/ },
  { to: "/planning", label: "Planning", match: /^\/planning/ }, { to: "/packing", label: "Packing", match: /^\/packing/ },
];
