import { openAndPrint } from "@/lib/orderForms";
import { code128Svg } from "@/lib/code128";
import { BRAND_NAME, LOGO_URL } from "@/lib/brand";
import { trimsApi } from "@/lib/erpApi";

// Paper for stock operations: the return note (RTV), the count sheet for a stock take, the sale note, and a helper that turns a typed roll ID or trim label into the
// reference the stock API wants.
const esc = (s: unknown) => String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dmy = (s?: string | null) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : String(s || ""); };
const money = (n: number) => n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const logo = () => '<img style="height:26px" src="' + esc(new URL(LOGO_URL, window.location.href).href) + '" onerror="this.style.display=\'none\'"/>';
const bars = (t: string) => { try { return code128Svg(t); } catch { return ""; } };
const CSS = "@page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}body{font:11px/1.35 Arial,Helvetica,sans-serif;color:#000;margin:0}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #000;padding:3px 5px;text-align:left}th{background:#eee;font-size:9px;text-transform:uppercase}td.n,th.n{text-align:right}h1{font-size:16px;margin:2px 0}.top{display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:5px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:6px 18px;margin:8px 0}.k{font-size:9px;text-transform:uppercase;color:#444}.v{font-weight:600;border-bottom:1px solid #999;min-height:14px}.sig{display:grid;grid-template-columns:1fr 1fr 1fr;gap:18px;margin-top:26px}.sig div{border-top:1px solid #000;padding-top:3px;font-size:10px}";
const head = (title: string, no: string) => '<div class="top"><div>' + logo() + "<h1>" + esc(title) + "</h1><div>" + esc(BRAND_NAME) + '</div></div><div style="text-align:right">' + bars(no) + "<div>" + esc(no) + "</div></div></div>";
const kv = (k: string, v: unknown) => '<div><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + "</div></div>";

/** A typed roll ID, or a trim label (TL000123), as { rollId } or { lotId }. */
export async function refOf(ref: string): Promise<{ rollId?: string; lotId?: number }> {
  const t = ref.trim();
  if (/^TL\d+$/i.test(t.replace(/^.*[=/]/, ""))) { const l = await trimsApi<any>("/lots/by-barcode/" + encodeURIComponent(t)); return { lotId: l.id }; }
  return { rollId: t.toUpperCase() };
}

export function printRtv(r: any): boolean {
  const rows = r.lines.map((l: any) => "<tr><td>" + esc(l.itemName) + "</td><td>" + esc(l.rollId || "lot " + l.lotId) + "</td><td>" + esc(l.uom) + '</td><td class="n">' + l.qty + '</td><td class="n">' + (l.value === null ? "" : money(l.value)) + "</td></tr>").join("");
  return openAndPrint("Return to vendor " + r.rtvNo, CSS, head("Return to vendor", r.rtvNo) + '<div class="grid">' + kv("Vendor", r.vendorName) + kv("Reason", r.reason) + kv("Status", r.status) + kv("Note", r.note) + "</div><table><thead><tr><th>Item</th><th>Roll or lot</th><th>Unit</th><th class='n'>Quantity</th><th class='n'>Value</th></tr></thead><tbody>" + rows + "</tbody></table>" +
    '<div class="sig"><div>Prepared by: ' + esc(r.createdBy) + "</div><div>Released by (store)</div><div>Received by (vendor or driver)</div></div>");
}

export function printCountSheet(s: any): boolean {
  const rows = s.rolls.map((r: any) => "<tr><td>" + esc(r.location) + "</td><td>" + esc(r.rollId) + "</td><td>" + esc(r.type) + '</td><td class="n">' + r.system + '</td><td class="n">&nbsp;</td></tr>').join("") + s.lots.map((l: any) => "<tr><td>" + esc(l.location) + "</td><td>" + esc(l.barcode) + "</td><td>" + esc(l.item) + '</td><td class="n">' + l.system + " " + esc(l.uom) + '</td><td class="n">&nbsp;</td></tr>').join("");
  return openAndPrint("Count sheet " + s.warehouse, CSS, head("Stock take sheet", "COUNT-" + s.warehouse) + '<div class="grid">' + kv("Warehouse", s.warehouse) + kv("Date", dmy(new Date().toISOString())) + "</div><table><thead><tr><th>Bin</th><th>Roll or label</th><th>Item</th><th class='n'>System</th><th class='n'>Counted</th></tr></thead><tbody>" + rows + "</tbody></table>" +
    '<div class="sig"><div>Counted by</div><div>Checked by</div><div>Date</div></div>');
}

export function printSale(s: any): boolean {
  const rows = s.lines.map((l: any) => "<tr><td>" + esc(l.itemName) + "</td><td>" + esc(l.rollId || "lot " + l.lotId) + '</td><td class="n">' + l.qty + " " + esc(l.uom) + '</td><td class="n">' + money(l.unitPrice) + '</td><td class="n">' + money(l.lineTotal) + "</td></tr>").join("");
  return openAndPrint("Sale " + s.saleNo, CSS, head("Material sale note", s.saleNo) + '<div class="grid">' + kv("Sold to", s.customerName) + kv("Date", dmy(String(s.createdAt).slice(0, 10))) + "</div><table><thead><tr><th>Item</th><th>Roll or lot</th><th class='n'>Quantity</th><th class='n'>Price</th><th class='n'>Total</th></tr></thead><tbody>" + rows + "</tbody></table>" +
    '<table style="width:50%;margin-left:auto"><tr><td>Goods</td><td class="n">' + money(s.goods) + "</td></tr><tr><td>VAT " + s.vatRate + '%</td><td class="n">' + money(s.vat) + "</td></tr><tr><td><b>Total</b></td><td class='n'><b>" + money(s.total) + '</b></td></tr></table><div class="sig"><div>Issued by: ' + esc(s.createdBy) + "</div><div>Received by (name, sign)</div><div>Date</div></div>");
}
