// What Antex starts with: departments, machines, routes, packaging, reasons and settings.
// Machines and departments come from the Fusion exports and the 1 December 2026 site visit. Head counts, packaging tares and default speeds are PLACEHOLDERS
// to be confirmed on site (each is marked "est."): they are all editable under Settings, and the system replaces run speeds with measured ones as it runs.

export type DeptDef = { key: string; name: string; lanes: boolean; minutesPerDay: number; targetEff: number; changeoverMin: number; defaultRate: number; colour: string };
export const DEPARTMENTS: DeptDef[] = [
  // minutes per day: the weekly plan minutes they already use (2,490 knitting days, 2,760 weaving) over five days
  { key: "knitting", name: "Knitting", lanes: false, minutesPerDay: 498, targetEff: 85, changeoverMin: 60, defaultRate: 6, colour: "#1b4b88" },
  { key: "weaving", name: "Weaving", lanes: true, minutesPerDay: 552, targetEff: 85, changeoverMin: 90, defaultRate: 4, colour: "#006600" },
  { key: "braiding", name: "Braiding", lanes: true, minutesPerDay: 552, targetEff: 85, changeoverMin: 30, defaultRate: 3, colour: "#7a3e9d" },
  { key: "school", name: "School cord", lanes: false, minutesPerDay: 552, targetEff: 85, changeoverMin: 30, defaultRate: 8, colour: "#b45309" },
  { key: "decor", name: "Decor", lanes: false, minutesPerDay: 552, targetEff: 85, changeoverMin: 30, defaultRate: 2, colour: "#0d5c7f" },
];

export type MachineDef = { code: string; name: string; dept: string; grp: string; kind: "production" | "prep" | "packing"; heads?: number; make?: string; notes?: string };
const M: MachineDef[] = [];
const add = (m: MachineDef) => M.push(m);
// Knitting: crochet machines KM1 to KM46, warpers, drawcord machine and the knitting packing machines
for (let i = 1; i <= 46; i++) add({ code: "KM" + i, name: "Knitting machine " + i, dept: "knitting", grp: "knit", kind: "production" });
add({ code: "KDCM", name: "Knitted drawcord machine", dept: "knitting", grp: "knit", kind: "production" });
for (let i = 1; i <= 4; i++) add({ code: "KSW-" + i, name: "Spandex warper " + i, dept: "knitting", grp: "spandex_warp", kind: "prep" });
for (let i = 1; i <= 3; i++) add({ code: "KYW-" + i, name: "Yarn warper " + i, dept: "knitting", grp: "yarn_warp", kind: "prep" });
for (let i = 1; i <= 3; i++) add({ code: "KPL" + i, name: "Lap folding " + i, dept: "knitting", grp: "pack_knit", kind: "packing" });
for (let i = 1; i <= 4; i++) add({ code: "KPR" + i, name: "Rolling " + i, dept: "knitting", grp: "pack_knit", kind: "packing" });
for (let i = 1; i <= 2; i++) add({ code: "KPS" + i, name: "Spooling " + i, dept: "knitting", grp: "pack_knit", kind: "packing" });
// Weaving: needle looms. One head makes one tape. Head counts are estimates (est.): WM14 is known to run four colours at once.
const WM_HEADS = [16, 12, 8, 8, 8, 6, 6, 6, 4, 4, 4, 4, 2, 4, 2, 2];
WM_HEADS.forEach((h, i) => add({ code: "WM" + (i + 1), name: "Needle loom " + (i + 1) + " (" + h + " heads, est.)", dept: "weaving", grp: "weave", kind: "production", heads: h, notes: "Head count is an estimate: confirm on site." }));
add({ code: "WYW-1", name: "Weaving warper 1", dept: "weaving", grp: "warp", kind: "prep" });
add({ code: "WYW-2", name: "Weaving warper 2", dept: "weaving", grp: "warp", kind: "prep" });
add({ code: "PK-WEAVE", name: "Weaving packing station", dept: "weaving", grp: "pack_weave", kind: "packing" });
// Braiding: braiders by number of heads, winders, tipping, gluing and knotting
[[12, 4], [13, 3], [16, 4], [21, 2], [32, 9], [18, 1], [48, 1]].forEach(([n, h]) => add({ code: "BM" + n, name: "Braider " + n + " (" + h + (h === 1 ? " head" : " heads") + ")", dept: "braiding", grp: "braid", kind: "production", heads: h, notes: "Registered in Fusion as " + (h > 1 ? "BM" + n + "-1 to BM" + n + "-" + h : "BM" + n) + "." }));
for (let i = 1; i <= 6; i++) add({ code: "BWM" + i, name: "Braiding winder " + i, dept: "braiding", grp: "wind", kind: "prep" });
for (let i = 1; i <= 2; i++) add({ code: "BTM-" + i, name: "Tipping machine " + i, dept: "braiding", grp: "tip", kind: "production" });
for (let i = 1; i <= 2; i++) add({ code: "MTM" + i, name: "Metal tipping machine " + i, dept: "braiding", grp: "tip", kind: "production" });
add({ code: "PTM3", name: "Plastic tipping machine 3", dept: "braiding", grp: "tip", kind: "production" });
add({ code: "BGM", name: "Braiding gluing machine", dept: "braiding", grp: "glue", kind: "production" });
add({ code: "BKM", name: "Braiding knotting machine", dept: "braiding", grp: "knot", kind: "production" });
add({ code: "PK-BRAID", name: "Braiding packing station", dept: "braiding", grp: "pack_braid", kind: "packing" });
// School cord
[["SC-BOCCA-L", "Bocca (big)"], ["SC-BOCCA-S", "Bocca (small)"], ["SC-COMEZ", "Comez"]].forEach(([c, n]) => add({ code: c, name: n, dept: "school", grp: "twist", kind: "production" }));
add({ code: "SC-SPOOL", name: "School cord spooling", dept: "school", grp: "twist", kind: "production" });
add({ code: "SCWM1", name: "School cord winder 1", dept: "school", grp: "wind", kind: "prep" });
add({ code: "SCWM2", name: "School cord winder 2", dept: "school", grp: "wind", kind: "prep" });
add({ code: "PK-SCHOOL", name: "School cord packing station", dept: "school", grp: "pack_school", kind: "packing" });
// Decor
[["DC-COVER", "Cover twist"], ["DC-DRIZIT", "Drizit"], ["DC-GALAN", "Galan"], ["DC-LOOM1219", "Decor loom 1219"], ["DC-LOOM2", "Decor loom 2"], ["DC-LIP", "Lip cord"], ["DC-RING", "Ring twist"], ["DC-SOUTACHE", "Soutache"], ["DC-TASSEL", "Tassel"], ["DC-TRIPOLINO", "Tripolino"], ["DC-WRAP", "Wrapping board"]]
  .forEach(([c, n]) => add({ code: c, name: n, dept: "decor", grp: "decor", kind: "production" }));
add({ code: "DC-WIND", name: "Decor winder", dept: "decor", grp: "wind", kind: "prep" });
add({ code: "PK-DECOR", name: "Decor packing station", dept: "decor", grp: "pack_decor", kind: "packing" });
add({ code: "PK-KNIT", name: "Knitting packing station", dept: "knitting", grp: "pack_knit", kind: "packing" });
export const MACHINES = M;

export type StepDef = { key: string; name: string; group: string; kind: "prep" | "main" | "post" | "pack"; optional?: boolean };
export type RouteDef = { key: string; name: string; steps: StepDef[] };
const pack = (g: string): StepDef => ({ key: "pack", name: "Packing", group: g, kind: "pack" });
export const ROUTES: RouteDef[] = [
  { key: "knitted", name: "Knitted elastic and tape", steps: [
    { key: "yarn_warp", name: "Yarn warping", group: "yarn_warp", kind: "prep" }, { key: "spandex_warp", name: "Spandex warping", group: "spandex_warp", kind: "prep" },
    { key: "knit", name: "Knitting", group: "knit", kind: "main" }, { key: "beam_tie", name: "Beam tying", group: "yarn_warp", kind: "post" }, pack("pack_knit")] },
  { key: "woven", name: "Woven tape and elastic", steps: [
    { key: "wind", name: "Winding (cone)", group: "wind", kind: "prep" }, { key: "warp", name: "Warping", group: "warp", kind: "prep" },
    { key: "weave", name: "Weaving", group: "weave", kind: "main" }, pack("pack_weave")] },
  { key: "braided", name: "Braided cord", steps: [
    { key: "wind", name: "Winding", group: "wind", kind: "prep" }, { key: "braid", name: "Braiding", group: "braid", kind: "main" },
    { key: "sew", name: "Sewing", group: "", kind: "post", optional: true }, { key: "knot", name: "Knotting", group: "knot", kind: "post", optional: true }, pack("pack_braid")] },
  { key: "lip", name: "Lip cord", steps: [
    { key: "wind", name: "Braiding winding (bobbin)", group: "wind", kind: "prep" }, { key: "braid", name: "Braiding", group: "braid", kind: "main" },
    { key: "lip", name: "Lipping", group: "decor", kind: "post" }, pack("pack_braid")] },
  { key: "twisted", name: "Twisted and school cord", steps: [
    { key: "wind", name: "Winding (bobbin and cone)", group: "wind", kind: "prep" }, { key: "twist", name: "Twisting", group: "twist", kind: "main" },
    { key: "sew", name: "Sewing", group: "", kind: "post", optional: true }, pack("pack_school")] },
  { key: "tipped", name: "Tipped lace", steps: [
    { key: "tip", name: "Tipping", group: "tip", kind: "main" }, { key: "bundle", name: "Counting and bundling", group: "", kind: "post" },
    { key: "glue", name: "Gluing", group: "glue", kind: "post", optional: true }, pack("pack_braid")] },
  { key: "decor1", name: "Decor, one stage", steps: [
    { key: "wind", name: "Winding (cone)", group: "wind", kind: "prep" }, { key: "decor", name: "Production", group: "decor", kind: "main" }, pack("pack_decor")] },
  { key: "decor2", name: "Decor, two stages", steps: [
    { key: "wind", name: "Winding (cone)", group: "wind", kind: "prep" }, { key: "stage1", name: "Production, first stage", group: "decor", kind: "prep" },
    { key: "decor", name: "Production, second stage", group: "decor", kind: "main" }, pack("pack_decor")] },
  { key: "hand", name: "Hand work", steps: [
    { key: "wind", name: "Winding (manual)", group: "wind", kind: "prep" }, { key: "hand", name: "Hand work", group: "decor", kind: "main" }, pack("pack_decor")] },
];

// Packaging. The tare weights are placeholders (est.): Antex to weigh each type once. Admin only, as Richard asked.
export const PACKAGING = [
  { key: "spool", name: "Spool", tareG: 45, defaultM: 100, canHold: false },
  { key: "roll", name: "Roll", tareG: 25, defaultM: 50, canHold: false },
  { key: "card", name: "Card", tareG: 6, defaultM: 25, canHold: false },
  { key: "bag", name: "Bag", tareG: 8, defaultM: 100, canHold: false },
  { key: "small_box", name: "Small box", tareG: 150, defaultM: 500, canHold: true },
  { key: "big_box", name: "Big box", tareG: 420, defaultM: 2500, canHold: true },
];

// Stop reasons come from Fusion (break down, yarn beam run out, spandex beam run out, yarn shortage, cord shortage, balance, cleaning, management stop).
export const STOP_REASONS: { name: string; dept?: string; offStandard?: boolean }[] = [
  { name: "Break down" }, { name: "Yarn beam run out", dept: "knitting" }, { name: "Spandex beam run out", dept: "knitting" }, { name: "Yarn shortage" }, { name: "Cord shortage", dept: "braiding" },
  { name: "Balance" }, { name: "Cleaning" }, { name: "Changeover" }, { name: "Waiting for set-up" }, { name: "No operator" }, { name: "Power cut", offStandard: true }, { name: "Management stop", offStandard: true }, { name: "Other" },
];
export const REJECT_REASONS = ["Wavey", "Double yarn", "Missing rubber", "Missing weft", "Rubber knots", "Dirty", "Line centre", "Broken end", "Wrong width", "Colour fault", "Short length", "Hairy", "Weight out", "Other"];
export const WASTE_CATEGORIES = ["Beam row", "Weft", "Warping", "Bobbins", "Spandex tail", "Yarn ends"];

// The top half of each department's set-up sheet, kept once per product. The bottom half (who set up, times, speeds, checked by) is captured on the tablet.
export type SetupField = { key: string; label: string; type: "number" | "text"; unit?: string };
export const SETUP_FIELDS: Record<string, SetupField[]> = {
  knitting: [
    { key: "needles", label: "Needles", type: "number" }, { key: "ends", label: "Ends (tapes across the machine)", type: "number" }, { key: "weft", label: "Weft", type: "text" }, { key: "pick", label: "Pick setting", type: "text" },
    { key: "rubberGauge", label: "Rubber gauge", type: "text" }, { key: "beams", label: "Beam counts and lengths", type: "text" }, { key: "stretch", label: "Stretch", type: "text" }, { key: "bars", label: "Bar directions", type: "text" },
  ],
  weaving: [
    { key: "weftGearA", label: "Weft gear A", type: "text" }, { key: "weftGearB", label: "Weft gear B", type: "text" }, { key: "pickGearA", label: "Pick gear A", type: "text" }, { key: "pickGearB", label: "Pick gear B", type: "text" },
    { key: "position", label: "Position", type: "text" }, { key: "colours", label: "Colours by head", type: "text" },
  ],
  braiding: [
    { key: "ends", label: "Ends per spindle", type: "number" }, { key: "bobbins", label: "Bobbins per colour", type: "text" }, { key: "gearA", label: "Gear A", type: "text" }, { key: "gearB", label: "Gear B", type: "text" }, { key: "gearC", label: "Gear C", type: "text" },
    { key: "yarnKg", label: "Yarn to issue", type: "number", unit: "kg" }, { key: "metresPerSpindle", label: "Metres per spindle", type: "number", unit: "m" }, { key: "sample", label: "Sample approved by", type: "text" },
  ],
  school: [{ key: "plies", label: "Plies", type: "text" }, { key: "colourCodes", label: "Colour codes (P numbers)", type: "text" }, { key: "twist", label: "Twist", type: "text" }],
  decor: [{ key: "article", label: "Article", type: "text" }, { key: "colourCodes", label: "Colour codes (P numbers)", type: "text" }, { key: "gauge", label: "Gauge or setting", type: "text" }],
};
/** What the setter records for each run (the bottom half of the sheet): the same on every department. */
export const SETUP_RESULT_FIELDS: SetupField[] = [
  { key: "setBy", label: "Set up by", type: "text" }, { key: "startAt", label: "Start time", type: "text" }, { key: "finishAt", label: "Finish time", type: "text" }, { key: "checkedBy", label: "Checked by", type: "text" },
  { key: "machineSpeed", label: "Machine speed", type: "number" }, { key: "runSpeed", label: "Run speed (m per minute)", type: "number", unit: "m/min" }, { key: "tension", label: "Yarn tension", type: "text" }, { key: "pieceWeight", label: "Piece weight (g per metre)", type: "number", unit: "g/m" },
];

// How Fusion's checklists map onto the tablet: when each is asked for.
export const CHECKLIST_RULES: Record<string, { dept: string; scope: "job" | "machine"; trigger: "setup" | "end" | "timed" | "manual"; times?: string[] }> = {
  "BEAM TIER": { dept: "knitting", scope: "job", trigger: "end" },
  "Braiding Checklist- End of production": { dept: "braiding", scope: "job", trigger: "end" },
  "Braiding Customer Packing List": { dept: "braiding", scope: "job", trigger: "manual" },
  "Braiding Quality Checklist": { dept: "braiding", scope: "machine", trigger: "timed", times: ["09:00", "12:00", "15:00"] },
  "Daily Quality Checks- Drawcord": { dept: "knitting", scope: "machine", trigger: "timed", times: ["09:00", "12:00", "15:00"] },
  "Machine Setup- Weaving": { dept: "weaving", scope: "job", trigger: "setup" },
  "Machine Setup-Knitting": { dept: "knitting", scope: "job", trigger: "setup" },
  "Machine stretch-Knitting": { dept: "knitting", scope: "machine", trigger: "timed", times: ["09:00", "12:00", "21:00", "00:00"] },
  "Yarn/Spandex Tying": { dept: "knitting", scope: "job", trigger: "end" },
};

/** Settings kept in ax_settings. Values marked est. are guesses until Antex confirms them. */
export const SETTINGS: Record<string, unknown> = {
  // From the financial benchmark Antex submitted: running costs less materials. The minute rate is worked out from this, the machines
  // ticked "counts in the rate", their working time, the weeks and the efficiency (ax/rates.ts). To be confirmed: does it cover knitting only?
  yearlyRunningCost: { value: 15957470, est: true },
  rateEfficiencyPct: 85,
  weightTolerancePct: 1.5,
  closeShortPct: { value: 2, est: true }, // how far short a line may go out and still count as sent in full
  yarnAllowancePct: 5,
  minRunsForMeasured: 3,
  packLeadDays: 1,
  bufferDays: 1,
  beamYieldM: { value: 20000, est: true },
  prepMinutes: { value: 120, est: true },
  planEfficiencyPct: 85,
  rejectCapKgWeek: 10,
  knitRejectTargetPct: 0.5,
  labelSize: "100x50",
  locations: ["Raw store", "Knitting packing", "Weaving packing", "Braiding packing", "School cord packing", "Decor packing", "Back packing area", "Dispatch"],
  stockOrderCustomer: "STOCK",
  overrunWarnPct: 25,
  slowDays: 60,                // finished stock that has not moved for this many days is called slow moving
  weeksPerYear: 48,
  coverWindowDays: 28,                          // days of yarn use that days of cover looks back over
  yarnWasteTargetPct: { value: 3, est: true },   // yarn waste as a percent of yarn issued: a starting target, Antex to confirm
  callEscalateMin1: 5,                          // an unanswered call for help turns red and goes to the next person after this many minutes
  callEscalateMin2: 15,                         // and to the one above after this many
};
