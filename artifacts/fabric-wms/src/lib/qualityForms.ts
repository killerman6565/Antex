import { openAndPrint } from "@/lib/orderForms";
import { BRAND_NAME, LOGO_URL } from "@/lib/brand";

// Paper for quality: the measurement sheet (from the style's spec, with room for each garment) and the AQL audit sheet.
const esc = (s: unknown) => String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const logo = () => '<img style="height:26px" src="' + esc(new URL(LOGO_URL, window.location.href).href) + '" onerror="this.style.display=\'none\'"/>';
const CSS = "@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box}body{font:10.5px/1.3 Arial,Helvetica,sans-serif;color:#000;margin:0}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #000;padding:3px 5px;text-align:left}th{background:#eee;font-size:9px;text-transform:uppercase}td.n,th.n{text-align:center}h1{font-size:16px;margin:2px 0}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:5px 14px;margin:8px 0}.k{font-size:9px;text-transform:uppercase;color:#444}.v{font-weight:600;border-bottom:1px solid #999;min-height:14px}.sig{display:grid;grid-template-columns:1fr 1fr 1fr;gap:18px;margin-top:22px}.sig div{border-top:1px solid #000;padding-top:3px;font-size:10px}";
const kv = (k: string, v: unknown) => '<div><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + "</div></div>";

export function printMeasurementSheet(spec: any, size: string): boolean {
  const garments = 6;
  const rows = spec.points.map((p: any) => "<tr><td>" + esc(p.code) + "</td><td>" + esc(p.name) + '</td><td class="n">' + (p.target ?? "") + '</td><td class="n">-' + p.tolMinus + " / +" + p.tolPlus + "</td>" + Array.from({ length: garments }, () => "<td>&nbsp;</td>").join("") + "</tr>").join("");
  return openAndPrint("Measurement sheet", CSS, logo() + "<h1>Measurement sheet</h1><div>" + esc(BRAND_NAME) + '</div><div class="grid">' + kv("Job", spec.order ? spec.order.orderNo : "") + kv("Customer", spec.order ? spec.order.customer : "") + kv("Style", spec.order ? spec.order.style : "") + kv("Size", size) + "</div>" +
    "<table><thead><tr><th>Code</th><th>Point of measure</th><th class='n'>Target</th><th class='n'>Tolerance</th>" + Array.from({ length: garments }, (_, i) => "<th class='n'>Garment " + (i + 1) + "</th>").join("") + "</tr></thead><tbody>" + rows + "</tbody></table>" + '<div class="sig"><div>Measured by</div><div>Checked by</div><div>Date</div></div>');
}

export function printAqlSheet(a: any, plan: any): boolean {
  return openAndPrint("AQL audit sheet", CSS, logo() + "<h1>AQL audit</h1><div>" + esc(BRAND_NAME) + '</div><div class="grid">' + kv("Job", a.orderNo) + kv("Customer", a.customer) + kv("Style", a.style) + kv("Lot size", plan.lot) + kv("Sample size (code " + plan.code + ")", plan.sample) + kv("Major AQL " + plan.majorAql + ": accept up to", plan.acMajor) + kv("Minor AQL " + plan.minorAql + ": accept up to", plan.acMinor) + kv("Audit", a.auditNo || "") + "</div>" +
    "<table><thead><tr><th>Defect class</th><th>Tally (sample of " + plan.sample + ")</th><th class='n'>Found</th><th class='n'>Accept up to</th></tr></thead><tbody><tr><td>Critical</td><td style='height:34px'>&nbsp;</td><td class='n'>&nbsp;</td><td class='n'>0</td></tr><tr><td>Major</td><td style='height:34px'>&nbsp;</td><td class='n'>&nbsp;</td><td class='n'>" + plan.acMajor + "</td></tr><tr><td>Minor</td><td style='height:34px'>&nbsp;</td><td class='n'>&nbsp;</td><td class='n'>" + plan.acMinor + "</td></tr></tbody></table>" +
    "<p>Result: pass only with no critical defect and majors and minors within their accept numbers. A failed audit holds the job from shipping until it is audited again and passes.</p>" + '<div class="sig"><div>Inspector</div><div>Quality manager</div><div>Date</div></div>');
}
