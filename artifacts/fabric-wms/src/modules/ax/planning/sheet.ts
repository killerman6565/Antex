import { antexLogoSvg } from "../brand/logo";
import { code128Svg } from "@/lib/code128";
import { fmtM, fmtDateTime, fmtNum, dueDay } from "../shared";
import type { SetupField } from "../types";

// The A4 job card as HTML: used by the Print button (new window) and by the print page (/planning/job/:id/print).
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type CardData = {
  job: any; product: any; setup: { fields: SetupField[]; resultFields: SetupField[]; values: Record<string, any>; by?: string; at?: string }; checklists: { code: string; text: string; trigger: string; times: string[] | null }[]; prep: any[];
  packagingName: string; materials: { lines: { code: string; name: string; needKg: number; issuedKg: number; toIssueKg: number; onHand: number; short: boolean }[]; hasBom: boolean; setupYarnKg: number | null } | null;
};

export const SHEET_CSS = `@page{size:A4;margin:10mm}*{box-sizing:border-box}body{font:11px/1.35 Arial,sans-serif;color:#111;margin:0}
h1{font-size:20px;margin:0}h2{font-size:12px;margin:10px 0 3px;text-transform:none;border-bottom:1.5px solid #111;padding-bottom:2px}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:3px 5px;text-align:left;vertical-align:top}th{background:#eee;font-size:10px}
.top{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #111;padding-bottom:6px}.top svg{height:54px}
.g{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}.g div{border-bottom:1px solid #ccc;padding:2px 0;display:flex;gap:6px}.g b{min-width:92px;color:#444;font-weight:600}
.box{display:inline-block;width:11px;height:11px;border:1.5px solid #111;vertical-align:-2px;margin-right:6px}.blank{height:20px}.est{color:#666;font-style:italic}
.noprint{margin:8px 0}@media print{.noprint{display:none}}`;

const dash = (v: unknown) => (v === undefined || v === null || v === "" ? "" : esc(v));

export function sheetBody(d: CardData): string {
  const j = d.job, p = d.product, f = d.setup.fields, v = d.setup.values;
  let bar = ""; try { bar = code128Svg(j.no, { module: 2, height: 54 }); } catch { /* the number is still printed */ }
  const row = (k: string, val: unknown) => `<div><b>${esc(k)}</b><span>${dash(val) || "&nbsp;"}</span></div>`;
  const setupRows = f.map((x) => `<tr><td>${esc(x.label)}</td><td>${dash(v[x.key])}${x.unit && v[x.key] ? " " + esc(x.unit) : ""}</td><td></td></tr>`).join("");
  const resRows = d.setup.resultFields.map((x) => `<tr><td>${esc(x.label)}${x.unit ? " (" + esc(x.unit) + ")" : ""}</td><td class="blank">${dash(v[x.key])}</td></tr>`).join("");
  const mats = d.materials?.lines.length ? `<table><tr><th>Material</th><th>Name</th><th>Need (kg)</th><th>Issued (kg)</th><th>To issue (kg)</th><th>Issued by / lot</th></tr>${d.materials.lines.map((m) => `<tr><td>${esc(m.code)}</td><td>${esc(m.name)}</td><td>${fmtNum(m.needKg, 1)}</td><td>${fmtNum(m.issuedKg, 1)}</td><td>${fmtNum(m.toIssueKg, 1)}</td><td></td></tr>`).join("")}</table>` : `<p>${d.materials?.setupYarnKg ? "Yarn to issue (from the set-up sheet): " + fmtNum(d.materials.setupYarnKg, 1) + " kg." : "No bill of materials is set for this product."}</p>`;
  const prep = d.prep.length ? `<table><tr><th>Job</th><th>Step</th><th>Machine</th><th>Starts</th><th>Finishes</th><th>Beams (est.)</th></tr>${d.prep.map((x) => `<tr><td>${esc(x.no)}</td><td>${esc(x.prepType)}</td><td>${esc(x.machine)}</td><td>${fmtDateTime(x.plannedStart)}</td><td>${fmtDateTime(x.plannedEnd)}</td><td>${x.beams?.beams ?? ""}</td></tr>`).join("")}</table>` : "<p>No prep jobs feed this job.</p>";
  const chk = (t: string) => d.checklists.filter((c) => c.trigger === t).map((c) => `<div><span class="box"></span>${esc(c.text)}${c.times?.length ? " (" + esc(c.times.join(", ")) + ")" : ""}</div>`).join("") || "<div>None.</div>";
  return `<div class="top"><div>${antexLogoSvg("10mm")}<h1>Job card</h1><div>Job <b>${esc(j.no)}</b> · ${esc(j.dept)}${j.kind === "prep" ? " · prep: " + esc(j.prepType) : ""}${j.draft ? " · DRAFT" : ""}</div></div><div style="text-align:center">${bar}<div>${esc(j.no)}</div></div></div>
<h2>Job</h2><div class="g">${row("Order", j.orderNo)}${row("Customer", j.customer)}${row("Product", j.productCode)}${row("Description", j.productName)}${row("Metres", fmtM(j.metres))}${row("Machine", (j.machine || "Not planned") + ", " + j.heads + (j.heads === 1 ? " head" : " heads"))}${row("Starts", fmtDateTime(j.plannedStart))}${row("Finishes", fmtDateTime(j.plannedEnd))}${row("Due", j.dueIso ? dueDay(j.dueIso) : "")}${row("Run rate", j.rateMpm === null ? "" : j.rateMpm + " m/min a head" + (j.rateSource === "measured" ? "" : " (est.)"))}${row("Packaging", d.packagingName)}${row("Box quantity", p?.boxQty ? fmtM(p.boxQty) : "")}${row("Weight per metre", d.job.pieceWeightGpm ? d.job.pieceWeightGpm + " g" : "")}${row("Width", p?.widthMm ? p.widthMm + " mm" : "")}</div>
<h2>Set-up sheet: settings</h2><table><tr><th style="width:38%">Setting</th><th style="width:30%">Value</th><th>Changed to (write here)</th></tr>${setupRows || "<tr><td colspan=3>No settings for this department.</td></tr>"}</table>
<h2>Set-up sheet: record this run</h2><table>${resRows}</table>
<h2>Checklist at set-up</h2>${chk("setup")}<h2>Checklist at the end</h2>${chk("end")}
<h2>Raw materials required</h2>${mats}<h2>Prep jobs feeding this job</h2>${prep}
<h2>Notes</h2><div class="blank" style="border-bottom:1px solid #999"></div><div class="blank" style="border-bottom:1px solid #999"></div><div class="blank" style="border-bottom:1px solid #999"></div>
<div style="margin-top:8px;color:#666">Printed ${fmtDateTime(new Date().toISOString())}. Scan the barcode at the tablet to open this job.</div>`;
}
