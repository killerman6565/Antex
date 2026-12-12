import { openAndPrint } from "@/lib/orderForms";
import { LOGO_URL } from "@/lib/brand";

// Prints a QMS record on one A4 page in black and white, laid out like the paper sheets: what, where, the numbers, the signatures.
// The same record can be filled in on a tablet or written by hand on this printout and typed in afterwards.

const esc = (s: unknown) => String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const dmy = (s?: string) => {
  const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[3] + "/" + m[2] + "/" + m[1] : String(s || "");
};

const CSS = `
@page { size: A4 portrait; margin: 10mm; }
* { box-sizing: border-box; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #000; margin: 0; }
.hd { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #000; padding-bottom: 6px; margin-bottom: 8px; }
.hd img { height: 34px; filter: grayscale(1); }
.hd h1 { font-size: 17px; margin: 0; }
.hd .ref { font-size: 10px; text-align: right; }
table { border-collapse: collapse; width: 100%; margin-bottom: 8px; }
th, td { border: 1px solid #000; padding: 4px 6px; text-align: left; vertical-align: top; }
th { background: #eee; font-size: 10px; text-transform: uppercase; }
.kv td:first-child { width: 22%; background: #f4f4f4; font-weight: bold; }
h2 { font-size: 12px; margin: 10px 0 4px; }
.res { font-size: 15px; font-weight: bold; border: 2px solid #000; display: inline-block; padding: 4px 14px; margin: 4px 0 8px; }
.sig td { height: 34px; }
.blank td { height: 20px; }
.note { min-height: 46px; }
`;

export type PrintInspection = {
  form: string;
  formName: string;
  cp: string;
  day: string;
  orderNo?: string;
  client?: string;
  style?: string;
  line?: string;
  operation?: string;
  checked?: number;
  defective?: number;
  defects?: { code: string; severity: string; qty: number }[];
  checklist?: { item: string; result: string }[];
  aql?: { lot: number; code: string; sample: number; majorAql: number; minorAql: number; acMajor: number; acMinor: number; majors: number; minors: number };
  signatures?: { role: string; name: string }[];
  result: string;
  disposition?: string;
  notes?: string;
  inspector?: string;
  id?: number;
};

const kv = (rows: [string, unknown][]) => '<table class="kv">' + rows.map(([k, v]) => "<tr><td>" + esc(k) + "</td><td>" + esc(v) + "</td></tr>").join("") + "</table>";

export function printInspection(i: PrintInspection): boolean {
  const head = [
    ["Date", dmy(i.day)], ["Order", i.orderNo || ""], ["Customer", i.client || ""], ["Style", i.style || ""], ["Line", i.line || ""],
    ...(i.operation ? [["Operation or area", i.operation] as [string, unknown]] : []), ["Inspector", i.inspector || ""],
  ] as [string, unknown][];
  let body = kv(head);

  if (i.aql) {
    const a = i.aql;
    body += "<h2>Sampling plan</h2>" + kv([
      ["Lot size", a.lot], ["Sample size", a.sample + " (code letter " + a.code + ")"],
      ["Major defects", "AQL " + a.majorAql + ": accept up to " + a.acMajor + ", found " + a.majors],
      ["Minor defects", "AQL " + a.minorAql + ": accept up to " + a.acMinor + ", found " + a.minors],
    ]);
  } else if (typeof i.checked === "number" && (i.form === "inline" || i.form === "eol" || i.form === "embell" || i.form === "finishing")) {
    const bad = Number(i.defective) || 0;
    const chk = Number(i.checked) || 0;
    body += "<h2>Result of the check</h2>" + kv([["Pieces checked", chk], ["Pieces with a defect", bad], ["Pass rate", chk > 0 ? Math.round(((chk - bad) / chk) * 1000) / 10 + "%" : ""]]);
  }

  if (i.defects && i.defects.length) {
    body += "<h2>Defects</h2><table><tr><th>Reason code</th><th>Severity</th><th>Quantity</th></tr>" + i.defects.map((d) => "<tr><td>" + esc(d.code) + "</td><td>" + esc(d.severity) + "</td><td>" + esc(d.qty) + "</td></tr>").join("") + "</table>";
  } else if (i.form !== "checklist" && i.form !== "packing") {
    body += "<h2>Defects</h2><table class='blank'><tr><th>Reason code</th><th>Severity</th><th>Quantity</th></tr>" + "<tr><td></td><td></td><td></td></tr>".repeat(5) + "</table>";
  }

  if (i.checklist && i.checklist.length) {
    body += "<h2>Checks</h2><table><tr><th>Item</th><th style='width:50px'>OK</th><th style='width:50px'>Fail</th><th style='width:50px'>N/A</th></tr>" +
      i.checklist.map((c) => "<tr><td>" + esc(c.item) + "</td><td>" + (c.result === "ok" ? "&#10003;" : "") + "</td><td>" + (c.result === "fail" ? "&#10007;" : "") + "</td><td>" + (c.result === "na" ? "-" : "") + "</td></tr>").join("") + "</table>";
  }

  if (i.signatures && i.signatures.length) {
    body += "<h2>Signatures</h2><table class='sig'><tr><th>Role</th><th>Name</th><th>Signature</th></tr>" + i.signatures.map((s) => "<tr><td>" + esc(s.role) + "</td><td>" + esc(s.name) + "</td><td></td></tr>").join("") + "</table>";
  }

  body += '<div class="res">Result: ' + esc(i.result || "") + (i.disposition ? " | " + esc(i.disposition) : "") + "</div>";
  body += "<h2>Comments</h2><table><tr><td class='note'>" + esc(i.notes || "") + "</td></tr></table>";
  if (i.form !== "packing") body += "<table class='sig'><tr><th>Inspector</th><th>Signature</th><th>Date</th></tr><tr><td>" + esc(i.inspector || "") + "</td><td></td><td></td></tr></table>";

  const header = '<div class="hd"><img src="' + esc(new URL(LOGO_URL, window.location.href).href) + '" onerror="this.style.display=\'none\'"/><h1>' + esc(i.formName) + '</h1><div class="ref">' + (i.id ? "Record " + i.id : "") + "</div></div>";
  return openAndPrint(i.formName, CSS, header + body, { fit: true });
}


// ── Scorecard ───────────────────────────────────────────────────────────────
export type ScoreLine = { name: string; latest: string; target: string; baseline: string; definition: string; detail: string; state: "good" | "bad" | "none" };
export type PrintScorecard = {
  date: string;
  groups: { owner: string; rows: ScoreLine[]; actions: { id: number; problem: string; due: string; late: boolean }[] }[];
  openActions: { id: number; problem: string; owner: string; due: string; late: boolean }[];
};

const SCORE_CSS = `
@page { size: A4 landscape; margin: 10mm; }
* { box-sizing: border-box; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5px; color: #000; margin: 0; }
.pg { page-break-after: always; }
.pg:last-child { page-break-after: auto; }
.hd { display: flex; align-items: center; justify-content: space-between; gap: 12px; border-bottom: 2px solid #000; padding-bottom: 5px; margin-bottom: 8px; }
.hd img { height: 30px; filter: grayscale(1); }
.hd h1 { font-size: 17px; margin: 0; }
.hd .sub { font-size: 10px; text-align: right; }
.who { font-size: 20px; font-weight: bold; margin: 0 0 2px; }
.note { font-size: 10px; margin: 0 0 6px; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #000; padding: 3px 6px; text-align: left; vertical-align: top; }
th { background: #e6e6e6; font-size: 9.5px; text-transform: uppercase; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
tr.k td { height: 33mm; }
td.num { width: 17%; }
td.big { width: 33%; }
.v { font-size: 17px; font-weight: bold; }
.s { color: #444; font-size: 9px; }
.tag { display: inline-block; border: 1px solid #000; padding: 0 5px; font-size: 9px; font-weight: bold; margin-left: 4px; }
.blank td { height: 9mm; }
.lines { border: 1px solid #000; height: 34mm; margin-bottom: 8px; }
h2 { font-size: 12px; margin: 10px 0 4px; }
.meta td { height: 8mm; }
.meta td:first-child { width: 14%; background: #f2f2f2; font-weight: bold; }
`;

const stateTag = (s: ScoreLine["state"]) => (s === "good" ? '<span class="tag">ON TARGET</span>' : s === "bad" ? '<span class="tag">OFF TARGET</span>' : "");
const blankRows = (cols: number, n: number) => ("<tr class='blank'>" + "<td></td>".repeat(cols) + "</tr>").repeat(n);

// The scorecard on paper, to hand out at the quality meeting. One cover page with every number, then a page (or two) for each owner
// with their own numbers and two empty columns beside each: what went right or wrong and why, and what will be done (fix it if it
// went badly; keep it going, use it elsewhere and note what was learned if it went well). Then the open actions, and a page to write
// down what the meeting agreed and what customers and the floor said.
export function printScorecard(s: PrintScorecard): boolean {
  const logo = esc(new URL(LOGO_URL, window.location.href).href);
  const header = (title: string, sub: string) =>
    '<div class="hd"><img src="' + logo + '" onerror="this.style.display=\'none\'"/><h1>' + esc(title) + '</h1><div class="sub">' + esc(sub) + "</div></div>";
  const date = dmy(s.date);

  // 1. Cover: every number on one page.
  const cover =
    '<div class="pg">' + header("Quality scorecard", date) +
    '<p class="note">Everyone here is measured on the numbers beside their name. Look at yours before the meeting. Be ready to say why they moved and what you will do about it.</p>' +
    '<table class="meta"><tr><td>Meeting date</td><td></td><td style="width:14%;background:#f2f2f2;font-weight:bold">Chair</td><td></td></tr><tr><td>Present</td><td colspan="3"></td></tr></table>' +
    "<h2>All the numbers</h2><table><thead><tr><th>Owner</th><th>KPI</th><th>Latest</th><th>Target</th><th>Based on</th></tr></thead><tbody>" +
    s.groups.map((g) => g.rows.map((r, i) => "<tr><td>" + (i === 0 ? "<b>" + esc(g.owner) + "</b>" : "") + "</td><td>" + esc(r.name) + "</td><td><b>" + esc(r.latest) + "</b>" + stateTag(r.state) + "</td><td>" + esc(r.target) + "</td><td class='s'>" + esc(r.detail) + "</td></tr>").join("")).join("") +
    "</tbody></table></div>";

  // 2. One section per owner.
  const owners = s.groups.map((g) => {
    const rows = g.rows.map((r) =>
      '<tr class="k"><td class="num"><b>' + esc(r.name) + '</b><div class="s">' + esc(r.definition.slice(0, 140)) + '</div></td><td class="num"><div class="v">' + esc(r.latest) + "</div>" + stateTag(r.state) +
      '<div class="s">Target ' + esc(r.target) + (r.baseline ? "<br>Started: " + esc(r.baseline) : "") + "<br>" + esc(r.detail) + '</div></td><td class="big"></td><td class="big"></td></tr>').join("");
    const acts = g.actions.length
      ? "<h2>Your open actions</h2><table><thead><tr><th style='width:6%'>No.</th><th>What</th><th style='width:12%'>Due</th><th style='width:22%'>Done? Note</th></tr></thead><tbody>" +
        g.actions.map((a) => "<tr><td>" + a.id + "</td><td>" + esc(a.problem.slice(0, 200)) + "</td><td>" + esc(dmy(a.due)) + (a.late ? " <b>(late)</b>" : "") + "</td><td></td></tr>").join("") + "</tbody></table>"
      : "";
    return '<div class="pg">' + header("Quality scorecard", date) + '<div class="who">' + esc(g.owner) + '</div><p class="note">Your numbers. Write the cause and the action next to each one, then bring this to the meeting.</p>' +
      "<table><thead><tr><th>KPI</th><th>Latest</th><th>What went right or wrong, and why?</th><th>What will we do? Went badly: how do we fix it. Went well: how do we keep it going or use it elsewhere. What did we learn?</th></tr></thead><tbody>" + rows + "</tbody></table>" + acts + "</div>";
  }).join("");

  // 3. Open actions across the factory, then what the meeting agreed.
  const open =
    '<div class="pg">' + header("Open corrective actions", date) +
    '<p class="note">Every action that is still open, oldest first. Each owner says where theirs stands.</p>' +
    "<table><thead><tr><th style='width:5%'>No.</th><th>What</th><th style='width:13%'>Owner</th><th style='width:10%'>Due</th><th style='width:26%'>Where is it now?</th></tr></thead><tbody>" +
    (s.openActions.length ? s.openActions.map((a) => "<tr><td>" + a.id + "</td><td>" + esc(a.problem.slice(0, 220)) + "</td><td>" + esc(a.owner) + "</td><td>" + esc(dmy(a.due)) + (a.late ? " <b>(late)</b>" : "") + "</td><td></td></tr>").join("") : "<tr><td colspan='5'>No open actions.</td></tr>") +
    "</tbody></table></div>";

  const agreed =
    '<div class="pg">' + header("What we agreed", date) +
    "<h2>Customer complaints and feedback since the last meeting</h2><div class='lines'></div>" +
    "<h2>Actions agreed at this meeting</h2><table><thead><tr><th>What will be done</th><th style='width:16%'>Who</th><th style='width:12%'>By when</th><th style='width:20%'>How we will know it worked</th></tr></thead><tbody>" + blankRows(4, 8) + "</tbody></table>" +
    "<h2>Anything to take to the management meeting</h2><div class='lines' style='height:22mm'></div></div>";

  return openAndPrint("Quality scorecard", SCORE_CSS, cover + owners + open + agreed);
}
