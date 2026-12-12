// Starting contents of the QMS lists, taken from a quality workbook.
// The app loads each list into the database once; after that the people in the factory edit it in Settings, Quality, not here.
// Change SEED_VERSION when a list here is rewritten: lists nobody has edited are replaced, lists somebody has edited are left alone.

export const SEED_VERSION = "v2";

// What the quality dashboard measures, and who is measured on it. "live" names the figure the app works out from its own records;
// the others have no data source yet. Targets stay blank until there is a baseline, except the two first-time-through targets from the
// QMS house slide. Owners are the people in the quality RACI; the ones marked as suggestions are for her to confirm.
export const SEED_KPIS: Record<string, string>[] = [
  { kpi: "Fit first time through", definition: "Fits approved at first submission / fits submitted", source: "Critical path approvals", owner: "", target: "90", baseline: "About 36% (pre-production diagnostic)", unit: "%", direction: "higher", live: "fit" },
  { kpi: "PPS first time through", definition: "PPS approved at first submission / PPS submitted", source: "Critical path approvals", owner: "", target: "90", baseline: "", unit: "%", direction: "higher", live: "pps" },
  { kpi: "Measurement gap", definition: "Measurement points out of tolerance / points measured at fit. A joint measuring workshop with the retailer is planned; its agreed method becomes the measuring SOP.", source: "Fit workbooks", owner: "", target: "", baseline: "", unit: "%", direction: "lower", live: "" },
  { kpi: "Inbound materials acceptance", definition: "Deliveries that passed the receiving inspection / deliveries received (suggested owner)", source: "Fabric stores receiving", owner: "", target: "", baseline: "", unit: "%", direction: "higher", live: "inbound" },
  { kpi: "Deliveries received with no discrepancy", definition: "Deliveries where every lot matched the delivery note / deliveries received (suggested owner)", source: "Fabric stores receiving", owner: "", target: "", baseline: "", unit: "%", direction: "higher", live: "delivery" },
  { kpi: "Open stock discrepancies", definition: "Fabric discrepancies (counted against the delivery note or the stock record) not yet resolved (suggested owner)", source: "Fabric stores discrepancies", owner: "", target: "0", baseline: "", unit: "count", direction: "lower", live: "discrepancies" },
  { kpi: "Material usage", definition: "Fabric used per garment. Still to be defined (marked with a question mark in the workbook). The app shows metres issued per unit cut.", source: "Fabric stores jobs", owner: "", target: "", baseline: "", unit: "m per garment", direction: "lower", live: "material" },
  { kpi: "In-line pass rate", definition: "Pieces passing the in-line check / pieces checked (suggested owner)", source: "Inspections", owner: "", target: "", baseline: "", unit: "%", direction: "higher", live: "inline" },
  { kpi: "End-of-line pass rate", definition: "Pieces passing the end-of-line inspection / pieces inspected (suggested owner)", source: "Inspections", owner: "", target: "", baseline: "", unit: "%", direction: "higher", live: "eol" },
  { kpi: "Daily rework rate", definition: "Units that needed rework / units made", source: "Production scoreboard", owner: "", target: "", baseline: "", unit: "%", direction: "lower", live: "rework" },
  { kpi: "Daily reject rate", definition: "Units that needed to be scrapped / units made", source: "Production scoreboard", owner: "", target: "", baseline: "", unit: "%", direction: "lower", live: "reject" },
  { kpi: "Print and embroidery pass rate", definition: "Pieces passing the print or embroidery check / pieces checked (suggested owner)", source: "Inspections", owner: "", target: "", baseline: "", unit: "%", direction: "higher", live: "embell" },
  { kpi: "Final inspection pass rate", definition: "Lots passing the final inspection / lots inspected (suggested owner)", source: "Inspections", owner: "", target: "", baseline: "", unit: "%", direction: "higher", live: "final" },
  { kpi: "Shortage", definition: "Units short at dispatch: ordered less dispatched, from the critical path. It is an in-full measure. To confirm whether a formal shortage report exists today.", source: "Critical path (ordered against dispatched)", owner: "", target: "", baseline: "", unit: "units", direction: "lower", live: "shortage" },
  { kpi: "RBA findings: major", definition: "FG audit: number of major findings", source: "RBA reports", owner: "", target: "", baseline: "", unit: "count", direction: "lower", live: "rbaMajor" },
  { kpi: "RBA findings: minor", definition: "FG audit: number of minor findings", source: "RBA reports", owner: "", target: "", baseline: "", unit: "count", direction: "lower", live: "rbaMinor" },
  { kpi: "DC rejects", definition: "Units rejected at the DC / units dispatched", source: "the DC receipt results", owner: "", target: "", baseline: "", unit: "%", direction: "lower", live: "dc" },
  { kpi: "Overdue corrective actions", definition: "Corrective actions past their due date (suggested owner)", source: "Non-conformances and actions", owner: "", target: "0", baseline: "", unit: "count", direction: "lower", live: "overdue" },
];

// The starter reason codes from the workbook's Lists tab. Used by every form that records a defect or a non-conformance.
export const SEED_REASONS: Record<string, string>[] = [
  "Material short or wrong lot", "Fabric fault", "Shade variation", "Shrinkage or GSM out of spec", "Trim or accessory error", "Lab test failure",
  "Workbook or spec incomplete", "Late gate or missed critical path", "Cutting or pattern error", "Measurement out of tolerance", "Stitching defect", "Seam puckering",
  "Broken needle or needle control breach", "Embroidery defect", "Print defect", "Placement error", "Pressing or finishing defect", "Care label or wash care error",
  "Packing or labelling error", "Other",
].map((reason) => ({ reason }));

// Tick-sheets, and the internal audit sheets (an audit is a tick-sheet about whether a procedure is being followed). One line per item.
// Edited in Settings, Quality. Starting wording, to be matched to the factory's own sheets.
const items = (...l: string[]) => l.join("\n");
const AUDIT_ITEMS = items(
  "The procedure is available where the work is done", "The procedure is the current revision and is signed", "The people doing the work know it and follow it",
  "The records are filled in", "The records are reviewed by the owner", "Problems found were raised, actioned and closed",
);
export const SEED_CHECKLISTS: Record<string, string>[] = [
  { key: "firstoff", name: "First-off approval (one garment per size)", cp: "CP-25", items: items(
    "Seal sample available and current", "Tech pack and spec at the line", "Fabric matches the approved colour, shade and weight", "Fabric lot and shade recorded",
    "Cut panels match the pattern", "Print or embroidery placement correct", "Stitch type and stitches per inch as specified", "Seams free of puckering, skipped and broken stitches",
    "Measurements within tolerance", "Neck, collar and labels attached correctly", "Care label correct and on the wearer's left", "Size label correct",
    "Trims as per the trim card", "Thread colour and type correct", "Pressing and finish acceptable", "Threads trimmed and garment clean", "Garment approved for bulk") },
  { key: "linestart", name: "Seal sample and job card at line start", cp: "CP-24", items: items(
    "Approved seal sample at the line and current", "Job card at the line and matches the order", "Spec and tech pack at the line", "Machines set up, needle type and size checked",
    "Thread colour and type correct", "Trims at the line match the trim card", "Bundle tickets present", "Visual standards (correct and incorrect) at the line", "Critical operations explained to the operators") },
  { key: "presubmit", name: "Pre-submission checklist (fit, PPS, first-off)", cp: "CP-13", items: items(
    "Tech pack at the current revision", "Pattern matches the approved version", "Fabric and trims as approved", "Measurements recorded against the spec", "Wash care and label checked against the spec",
    "Lab and print reports registered", "Workbook completed by the named owner", "Photos taken", "Sample signed by QC before submission") },
  { key: "cutting", name: "Pattern, marker and lay check before cutting", cp: "CP-22", items: items(
    "Marker checked against the approved pattern", "Fabric relaxed for the required time", "Rolls grouped by shade lot", "Roll sheet attached to the lay sheet",
    "Lay height recorded and within the limit", "Panels checked against the spec after cutting", "Bundles ticketed by size and shade") },
  { key: "dispatch", name: "Carton quantity against the packing list", cp: "CP-41", items: items(
    "Packing list from the merchandiser available", "Cartons counted against the packing list", "Units counted against the order quantity", "Size ratio correct",
    "Carton marks and labels correct", "Final inspection passed or released by the named person", "Shortages flagged to the merchandiser") },
  { key: "audit1", name: "Internal audit: inbound raw materials", cp: "", items: AUDIT_ITEMS },
  { key: "audit2", name: "Internal audit: pre-production", cp: "", items: AUDIT_ITEMS },
  { key: "audit3", name: "Internal audit: production (sewing lines)", cp: "", items: AUDIT_ITEMS },
  { key: "audit4", name: "Internal audit: finishing", cp: "", items: AUDIT_ITEMS },
  { key: "audit5", name: "Internal audit: dispatch", cp: "", items: AUDIT_ITEMS },
  { key: "audit6", name: "Internal audit: audits, non-conformance and complaints handling", cp: "", items: AUDIT_ITEMS },
];

// The meetings and their agendas, from the two meeting tabs of the workbook. They are shown as a pop-up on the quality dashboard:
// the meetings are held in person, so the app only holds the agenda.
export const SEED_MEETINGS: Record<string, string>[] = [
  { meeting: "Daily quality slot", purpose: "Raise yesterday's quality problems, agree who fixes them today, and flag today's risks", when: "Daily, first 10 minutes of the existing morning production meeting, standing", chair: "Quality manager (or QC on the floor)", attendees: "Production supervisor, team leaders, cutting, heat transfer and packing leads", record: "Daily quality log, one line per issue. It feeds the weekly review." },
  { meeting: "Weekly quality review", purpose: "Review the week's numbers, choose one defect to fix properly, and check last week's fixes worked", when: "Weekly, 45 minutes, in the existing Tuesday 10:00 slot", chair: "MD for months 1 to 2; quality manager from month 3, with the MD joining for item 6 only", attendees: "Quality manager, production supervisor, merchandiser. Fabric store manager and maintenance only when an item needs them.", record: "Action log (owner, due date, closed date); one fix sheet per defect of the week. In the last review of the month add 5 minutes on the month's trend." },
  { meeting: "Quality review meeting (management)", purpose: "Review last month's numbers, owners explain their own, choose the focus defect, sign off fixes", when: "Monthly, Tuesday 10:00, 45 minutes", chair: "MD", attendees: "Quality manager, merchandiser, head of production or production supervisor, fabric store manager. Maintenance for item 6 when needed", record: "NCR and CAPA log" },
];
const ag = (meeting: string, no: string, item: string, lead: string, mins: string, input: string, output: string): Record<string, string> => ({ meeting, no, item, lead, mins, input, output });
export const SEED_AGENDAS: Record<string, string>[] = [
  ag("Daily quality slot", "1", "Yesterday's quality issues", "Quality manager", "4", "In-line QC sheets, end-of-line checks, held bundles or boxes", "Issues named per line, each with a reason code"),
  ag("Daily quality slot", "2", "Actions", "Team leaders", "4", "Today's daily quality log", "One action per issue with owner and time; repeat issues flagged for the weekly review"),
  ag("Daily quality slot", "3", "Today's watch-outs", "Production supervisor", "2", "Styles starting, first-offs due, the retailer submissions due", "Seal sample at the line; first-offs scheduled"),
  ag("Daily quality slot", "4", "Customer complaints and feedback", "Merchandiser", "2", "Any DC reject or complaint since yesterday", "The customer is told what is being done, even if it is not solved yet (a quick answer earns trust)"),
  ag("Weekly quality review", "1", "Last week's actions", "Quality manager", "5", "Action log", "Each action closed, or re-dated by its owner"),
  ag("Weekly quality review", "2", "Scorecard", "Quality manager", "10", "The printed scorecard from the quality dashboard, this week against last week", "Each owner explains any metric that moved: what went right or wrong, and what they will do"),
  ag("Weekly quality review", "3", "Submissions and the retailer feedback", "Merchandiser", "10", "Fit and PPS sent, passed and failed; DC complaints and rejects", "Each failure marked: ours, unclear requirement, or cause unknown"),
  ag("Weekly quality review", "4", "Defect of the week", "Quality manager, production supervisor", "12", "Daily quality logs for the week, tallied by reason code", "One defect chosen; root cause; one fix with owner and date"),
  ag("Weekly quality review", "5", "Materials and machines", "Production supervisor", "3", "Only defects caused by fabric or breakdowns", "Supplier or maintenance action, if needed"),
  ag("Weekly quality review", "6", "Decisions and close", "Chair", "5", "Fix sheets and open decisions", "Fixes signed off; next week's priorities"),
  ag("Quality review meeting (management)", "1", "Last week's actions and open fix sheets", "Quality manager", "5", "NCR and CAPA log, open and overdue", "Overdue items closed or re-dated by the owner"),
  ag("Quality review meeting (management)", "2", "Scorecard", "Quality manager", "8", "The printed scorecard from the quality dashboard", "Each owner says why their number moved"),
  ag("Quality review meeting (management)", "3", "Submissions last week", "Merchandiser", "8", "Orders sent for approval, passed and failed, from the critical path", "Each failure marked our fault, unclear requirement, or cause unknown; fix sheet started for ours"),
  ag("Quality review meeting (management)", "4", "DC and the retailer feedback", "Merchandiser", "5", "DC complaints, rejects and receipts", "Complaints logged with an owner"),
  ag("Quality review meeting (management)", "5", "Defects and rejects by stage", "Quality manager, production supervisor", "8", "Reason code ranking; rejects by stage, month to date against last month", "Focus defect chosen for the floor meeting"),
  ag("Quality review meeting (management)", "6", "Materials and machines", "Fabric store manager, production supervisor", "6", "Late, short or faulty deliveries; breakdowns that caused defects", "Supplier or maintenance actions with owners"),
  ag("Quality review meeting (management)", "7", "Decisions and sign-off", "MD", "5", "Fix sheets raised this week", "Solutions signed off or sent back"),
];
