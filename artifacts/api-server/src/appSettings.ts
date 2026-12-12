import { Router, type IRouter } from "express";
import { query } from "./lib/pg";
import { requireAdmin } from "./lib/authorization";
import { audit } from "./lib/audit";
import { fail, bad } from "./purchasing/util";

// Business rules a factory sets for itself, kept one row each in app_settings. The code holds the defaults and the limits, so an empty table behaves
// like the version before these settings existed. Mounted at /api/app-settings (read by anyone, written by an administrator).
export type Def = { key: string; group: string; label: string; help: string; kind: "int" | "num" | "choice" | "text"; def: any; min?: number; max?: number; pattern?: string; patternHelp?: string; choices?: { value: string; label: string }[] };

export const DEFS: Def[] = [
  { key: "lead.materialDays", group: "Delivery prediction", label: "Working days from materials arriving to sewing", help: "How long it takes, once the fabric and trims are in, to cut and get the job onto the line. The prediction adds this to the date materials are ready. Set it to what is realistic for your factory.", kind: "int", def: 2, min: 0, max: 30 },
  { key: "quality.inlineAmberPct", group: "Quality", label: "In-line defects: amber from (% of units checked)", help: "A line whose defects found at the line check pass this share in an hour turns amber.", kind: "num", def: 3, min: 0, max: 100 },
  { key: "quality.inlineRedPct", group: "Quality", label: "In-line defects: red from (% of units checked)", help: "A line over this share in an hour turns red and raises a call for quality.", kind: "num", def: 6, min: 0, max: 100 },
  { key: "quality.receivingFailPct", group: "Quality", label: "Receiving check fails when defects pass (% of the sample)", help: "A delivery whose sample has more defects than this share fails its check and opens a supplier non-conformance.", kind: "num", def: 5, min: 0, max: 100 },
  { key: "finance.costOfMoneyPct", group: "Money", label: "Cost of money (yearly %)", help: "What it costs the business to have cash tied up in stock or waiting to be paid: your overdraft or prime rate. Used by the sourcing comparison to put a rand figure on lead time.", kind: "num", def: 11.75, min: 0, max: 60 },
  { key: "flow.cutMinutesPerUnit", group: "Job flow", label: "Cutting: expected minutes per garment", help: "A cutting job is expected to take this many minutes per garment (laying, cutting and bundling together). A job that runs well over is asked about; a job that is slightly over is not.", kind: "num", def: 0.5, min: 0.05, max: 10 },
  { key: "flow.overrunPct", group: "Job flow", label: "Ask why when a job runs this much over its expected time (%)", help: "Only jobs over by more than this are asked why. Below it nobody is bothered.", kind: "int", def: 50, min: 5, max: 500 },
  { key: "portal.enabled", group: "Customer portal", label: "Customer portal", help: "Off by default. When on, customers you switch on individually can see their own orders, approve samples and ask questions. They never see costs, other customers or internal notes.", kind: "choice", def: "off", choices: [{ value: "off", label: "Off" }, { value: "on", label: "On" }] },
  { key: "portal.shareLinks", group: "Customer portal", label: "Share links without a sign-in", help: "Off by default. When on, a read-only link for one order or one customer can be made, which expires and can be revoked.", kind: "choice", def: "off", choices: [{ value: "off", label: "Off" }, { value: "on", label: "On" }] },
  { key: "people.capableLevel", group: "People", label: "Counts as able to run an operation from skill level", help: "On the skills matrix a person at this level or above can run the operation on their own. Critical skills cover, the training plan and the bulletin's skills check all use it.", kind: "int", def: 3, min: 2, max: 4 },
  { key: "people.trainingHorizonDays", group: "People", label: "Training plan looks ahead (days)", help: "The training plan suggests teaching operations that jobs due inside this many days need and fewer than two people can run.", kind: "int", def: 28, min: 7, max: 120 },
  { key: "people.inductionWindowDays", group: "People", label: "Induction checklist for starters in the last (days)", help: "An operator whose start date is inside this window gets the induction and probation checklist.", kind: "int", def: 120, min: 30, max: 365 },
  { key: "backup.weekly", group: "Backups", label: "Weekly backup", help: "A full backup of the database is made every Friday from 18:00 and kept. Switch off only if you back up some other way.", kind: "choice", def: "on", choices: [{ value: "on", label: "On" }, { value: "off", label: "Off" }] },
  { key: "backup.keep", group: "Backups", label: "Weekly backups to keep", help: "Older ones are removed. Each is a few megabytes for a small factory and tens of megabytes for a large one.", kind: "int", def: 8, min: 2, max: 60 },
  { key: "assistant.monthlyCapRand", group: "AI assistant", label: "Monthly limit for the AI assistant (rand)", help: "The assistant stops answering when its estimated cost this month reaches this amount. The cost is estimated from the words each answer used and the prices below. The real cost is taken from the app's Replit AI credits, so use the estimate as a guide and watch the credits.", kind: "int", def: 500, min: 0, max: 100000 },
  { key: "assistant.model", group: "AI assistant", label: "AI model", help: "The model the assistant asks Replit's AI service for. If an answer says the model is not offered, pick one from the list on Replit's AI Integrations page.", kind: "text", def: "gpt-4.1-mini", pattern: "^[A-Za-z0-9._-]{3,60}$", patternHelp: "a model name" },
  { key: "assistant.inputUsdPerMillion", group: "AI assistant", label: "Price per million words in (US dollars, estimate)", help: "Used only to estimate cost. A placeholder: check the price of the model you chose.", kind: "num", def: 3, min: 0, max: 1000 },
  { key: "assistant.outputUsdPerMillion", group: "AI assistant", label: "Price per million words out (US dollars, estimate)", help: "Used only to estimate cost. A placeholder: check the price of the model you chose.", kind: "num", def: 15, min: 0, max: 1000 },
  { key: "assistant.usdToZar", group: "AI assistant", label: "Rand per US dollar", help: "Used to turn the estimate into rand.", kind: "num", def: 18.5, min: 1, max: 100 },
  { key: "bonus.enabled", group: "People", label: "Team bonus calculator", help: "Off by default because pay rules are sensitive. When on, People, Team bonus shows what each line would earn for a week from its efficiency on standard minutes. It only calculates; nothing is paid or exported.", kind: "choice", def: "off", choices: [{ value: "off", label: "Off" }, { value: "on", label: "On" }] },
  { key: "bonus.basePct", group: "People", label: "Bonus starts above (% on standard)", help: "A line earns nothing until its weekly efficiency on standard minutes passes this.", kind: "num", def: 70, min: 0, max: 200 },
  { key: "bonus.randPerPoint", group: "People", label: "Bonus per operator for each point above the start (rand)", help: "Rand per operator per week for every percentage point above the start.", kind: "num", def: 12, min: 0, max: 100000 },
  { key: "bonus.capRand", group: "People", label: "Bonus cap per operator per week (rand)", help: "The most one operator can earn from the bonus in a week. 0 means no cap.", kind: "num", def: 400, min: 0, max: 1000000 },
  { key: "lead.finishDays", group: "Delivery prediction", label: "Working days from sewing finished to dispatch", help: "Finishing, final inspection, packing and loading after the last garment is sewn. The prediction adds this to the sewing end date.", kind: "int", def: 2, min: 0, max: 30 },
  { key: "invoice.defaultStatus", group: "Invoicing", label: "New customer invoices are", help: "Issued straight away, or saved as a draft that someone checks and issues. A draft does not count in the ageing or the accounting export until it is issued. Either way you can choose when you make the invoice.", kind: "choice", def: "issued", choices: [{ value: "issued", label: "Issued straight away" }, { value: "draft", label: "Saved as a draft first" }] },
  { key: "finance.baseCurrency", group: "Invoicing", label: "Base currency", help: "The currency the books are kept in. Invoices in another currency are converted at the rate in force when they are issued.", kind: "text", def: "ZAR", pattern: "^[A-Z]{3}$", patternHelp: "a three-letter currency code such as ZAR" },
  { key: "accounting.format", group: "Accounting package", label: "Export for", help: "The layout of the accounting export (Finance, Accounting export). Sage and Xero each have their own column headings; the generic layout is the plain one.", kind: "choice", def: "generic", choices: [{ value: "generic", label: "Plain CSV" }, { value: "sage", label: "Sage" }, { value: "xero", label: "Xero" }] },
  { key: "accounting.salesAccount", group: "Accounting package", label: "Sales account code in the export", help: "The ledger account sales invoices are posted to in the export (Xero's usual one is 200).", kind: "text", def: "200", pattern: "^[A-Za-z0-9./ -]{1,20}$", patternHelp: "up to 20 letters, numbers, dots, dashes or slashes" },
  { key: "accounting.purchasesAccount", group: "Accounting package", label: "Purchases account code in the export", help: "The ledger account supplier and contractor bills are posted to in the export (Xero's usual one is 300).", kind: "text", def: "300", pattern: "^[A-Za-z0-9./ -]{1,20}$", patternHelp: "up to 20 letters, numbers, dots, dashes or slashes" },
  { key: "bill.secondApprovalOver", group: "Bills from suppliers and contractors", label: "A second person must approve bills of or above (0 = never)", help: "A bill at or above this total in rand cannot be approved by the person who captured it. In the demo everyone shares one sign-in, so the rule is not applied there.", kind: "num", def: 0, min: 0, max: 100000000 },
  { key: "aftercost.basis", group: "After-costing", label: "Compare the costing against", help: "Units cut, units shipped, or both side by side. Cut is what the job cost to make; shipped is what the customer got and what was invoiced.", kind: "choice", def: "both", choices: [{ value: "both", label: "Both" }, { value: "cut", label: "Units cut" }, { value: "shipped", label: "Units shipped" }] },
  { key: "aftercost.rateBasis", group: "After-costing", label: "Cost own sewing on", help: "Minutes people were at work (present), or only the minutes the line controlled (present less lost time outside the line's control).", kind: "choice", def: "present", choices: [{ value: "present", label: "Present minutes" }, { value: "onstandard", label: "On-standard minutes" }] },
];

export async function getSettings(): Promise<Record<string, any>> {
  const rows = await query("SELECT key, value FROM app_settings").catch(() => [] as any[]);
  const stored: Record<string, any> = {};
  for (const r of rows) stored[r.key] = r.value;
  const out: Record<string, any> = {};
  for (const d of DEFS) out[d.key] = d.key in stored && valid(d, stored[d.key]) === null ? stored[d.key] : d.def;
  return out;
}
export async function getSetting<T = any>(key: string): Promise<T> { return (await getSettings())[key] as T; }

/** null when the value is acceptable, otherwise what is wrong. */
function valid(d: Def, v: any): string | null {
  if (d.kind === "int" || d.kind === "num") {
    if (typeof v !== "number" || !Number.isFinite(v)) return d.label + " must be a number.";
    if (d.kind === "int" && !Number.isInteger(v)) return d.label + " must be a whole number.";
    if (d.min !== undefined && v < d.min) return d.label + " cannot be below " + d.min + ".";
    if (d.max !== undefined && v > d.max) return d.label + " cannot be above " + d.max + ".";
    return null;
  }
  if (d.kind === "choice") return d.choices!.some((c) => c.value === v) ? null : d.label + " must be one of " + d.choices!.map((c) => c.value).join(", ") + ".";
  if (typeof v !== "string" || !new RegExp(d.pattern || "^.{0,60}$").test(v)) return d.label + " must be " + (d.patternHelp || "text") + ".";
  return null;
}

const router: IRouter = Router();
router.get("/", async (_req, res) => {
  try { const s = await getSettings(); res.json({ settings: s, defs: DEFS.map((d) => ({ ...d, value: s[d.key] })) }); } catch (e) { fail(res, e); }
});
router.put("/", requireAdmin, async (req, res) => {
  try {
    const body = req.body && typeof req.body.settings === "object" && req.body.settings ? req.body.settings : req.body || {};
    const changed: string[] = [];
    for (const [k, v] of Object.entries(body)) {
      const d = DEFS.find((x) => x.key === k);
      if (!d) throw bad("There is no setting called " + k + ".");
      const why = valid(d, v);
      if (why) throw bad(why);
    }
    for (const [k, v] of Object.entries(body)) {
      await query("INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2::jsonb, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [k, JSON.stringify(v)]);
      changed.push(k);
    }
    if (changed.length) await audit(req, "update", "app_settings", changed.join(","));
    res.json({ ok: true, settings: await getSettings() });
  } catch (e) { fail(res, e); }
});
export default router;
