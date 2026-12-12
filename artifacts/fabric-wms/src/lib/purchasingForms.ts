import { openAndPrint } from "@/lib/orderForms";
import { code128Svg } from "@/lib/code128";
import { BRAND_NAME, LOGO_URL } from "@/lib/brand";

// Paper forms for Purchasing: the purchase order (with VAT), the ASN booking slip and the requirements sheet. A4, black and white, same look as the other forms.
const esc = (s: unknown) => String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dmy = (s?: string | null) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : String(s || ""); };
const money = (n: number) => n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (n: number) => n.toLocaleString("en-ZA", { maximumFractionDigits: 3 });

const CSS =
  "@page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}body{font:11px/1.35 Arial,Helvetica,sans-serif;color:#000;margin:0}" +
  ".top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:8px}.logo{height:34px}" +
  "h1{font-size:18px;margin:0}.sub{font-size:11px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:6px 18px;margin:8px 0}.k{font-size:9px;text-transform:uppercase;color:#444}.v{font-weight:600;min-height:14px;border-bottom:1px solid #999}" +
  "table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #000;padding:3px 5px;text-align:left}th{background:#eee;font-size:9px;text-transform:uppercase}td.n,th.n{text-align:right}" +
  ".tot{width:55%;margin-left:auto}.tot td{border:none;border-bottom:1px solid #999}.sig{display:grid;grid-template-columns:1fr 1fr 1fr;gap:18px;margin-top:26px}.sig div{border-top:1px solid #000;padding-top:3px;font-size:10px}" +
  ".bar{text-align:right}.bar svg{height:34px}.note{margin-top:8px;font-size:10px}.tb{height:20px}";

const head = (title: string, sub: string, code: string) => {
  const logo = '<img class="logo" src="' + esc(new URL(LOGO_URL, window.location.href).href) + '" onerror="this.style.display=\'none\'"/>';
  let bar = "";
  try { bar = code128Svg(code); } catch { bar = ""; }
  return '<div class="top"><div>' + logo + "<h1>" + esc(title) + "</h1><div class='sub'>" + esc(BRAND_NAME) + " · " + esc(sub) + '</div></div><div class="bar">' + bar + "<div>" + esc(code) + "</div></div></div>";
};
const kv = (k: string, v: unknown) => '<div><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + "</div></div>";

export function printPo(po: any): boolean {
  const rows = (po.lines || []).map((l: any, i: number) =>
    "<tr><td>" + (i + 1) + "</td><td>" + esc(l.itemCode) + "</td><td>" + esc(l.description) + (l.colour ? " · " + esc(l.colour) : "") + (l.size ? " · " + esc(l.size) + "" : "") + "</td><td>" + esc(l.uom) + '</td><td class="n">' + qty(l.qtyOrdered) +
    '</td><td class="n">' + money(l.unitPrice) + '</td><td class="n">' + (l.landedExtraPerUnit ? money(l.landedExtraPerUnit) : "") + "</td><td>" + dmy(l.due || po.due) + '</td><td class="n">' + money(l.lineTotal) + "</td></tr>").join("");
  const t = po.totals || { goods: 0, landed: 0, vat: 0, total: 0 };
  const body = head(po.kind === "product" ? "Production purchase order" : "Purchase order", po.poNo + (po.revision ? " · revision " + po.revision : ""), po.poNo) +
    '<div class="grid">' + kv("Vendor", po.vendorName) + kv("Date", dmy(po.poDate)) + kv("Delivery due", dmy(po.due)) + kv("Job", po.orderNo || "") + kv("Terms", po.terms) + kv("Deliver to", po.warehouseId) + "</div>" +
    "<table><thead><tr><th>#</th><th>Code</th><th>Description</th><th>Unit</th><th class='n'>Quantity</th><th class='n'>Price</th><th class='n'>Landed extra</th><th>Due</th><th class='n'>Line total</th></tr></thead><tbody>" + rows + "</tbody></table>" +
    '<table class="tot"><tr><td>Goods</td><td class="n">' + po.currency + " " + money(t.goods) + "</td></tr><tr><td>Landed extras</td><td class='n'>" + money(t.landed) + "</td></tr><tr><td>VAT " + esc(po.vatRate) + "%</td><td class='n'>" + money(t.vat) + "</td></tr><tr><td><b>Total</b></td><td class='n'><b>" + po.currency + " " + money(t.total) + "</b></td></tr></table>" +
    (po.notes ? '<div class="note"><b>Notes:</b> ' + esc(po.notes) + "</div>" : "") +
    '<div class="sig"><div>Raised by: ' + esc(po.createdBy) + "</div><div>Approved by: " + esc(po.approvedBy) + "</div><div>Vendor acceptance (name, date)</div></div>";
  return openAndPrint("Purchase order " + po.poNo, CSS, body);
}

export function printAsnSlip(a: any): boolean {
  const body = head("Delivery booking slip", "ASN " + a.ref, a.ref) +
    '<div class="grid">' + kv("Vendor", a.supplier) + kv("Purchase order", a.po) + kv("Booked for", dmy(a.booked_for || a.bookedFor)) + kv("Bay", a.bay || "") + kv("Vessel or carrier", a.vessel || "") + kv("ETD / ETA", dmy(a.etd) + " / " + dmy(a.eta)) + kv("Delivery note", a.dn || "") + kv("Rolls expected", a.roll_count ?? "") + "</div>" +
    '<div class="note">Gate: record the vehicle and time in. Stores: tick off against the expected delivery (' + esc(a.ref) + ') on the receiving screen.</div>' +
    '<div class="sig"><div>Gate (name, time in)</div><div>Stores (name)</div><div>Manager (name)</div></div>';
  return openAndPrint("ASN " + a.ref, CSS, body);
}

export function printRequirements(r: any): boolean {
  const rows = (r.lines || []).map((l: any) => "<tr><td>" + esc(l.kind) + "</td><td>" + esc(l.description) + (l.colour ? " · " + esc(l.colour) : "") + "</td><td>" + esc(l.uom) + '</td><td class="n">' + qty(l.required) + '</td><td class="n">' + qty(l.onHand) + '</td><td class="n">' + qty(l.onOrder) + '</td><td class="n"><b>' + qty(l.short) + "</b></td><td></td></tr>").join("");
  const body = head("Material requirements", r.job.orderNo, "REQ-" + r.job.orderNo) +
    '<div class="grid">' + kv("Job", r.job.orderNo) + kv("Customer", r.job.customer) + kv("Style", r.job.style) + kv("Delivery", dmy(r.job.delivery)) + "</div>" +
    "<table><thead><tr><th>Kind</th><th>Material</th><th>Unit</th><th class='n'>Required</th><th class='n'>On hand</th><th class='n'>On order</th><th class='n'>Short</th><th>Ordered on (PO no.)</th></tr></thead><tbody>" + rows + "</tbody></table>" +
    '<div class="note">On hand is shared between jobs: two jobs can both be covered by the same stock.</div><div class="sig"><div>Prepared by</div><div>Buyer</div><div>Date</div></div>';
  return openAndPrint("Requirements " + r.job.orderNo, CSS, body);
}
