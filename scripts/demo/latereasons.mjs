// Late steps with a reason, and for some of them an owner and a plan, so the late-reasons views (Late orders and actions,
// the late reasons report, Management) have real content. Runs after om and cp: it reads every job's steps, and gives most
// steps that finished late a reason that fits the step. A few are left without one on purpose, to show the prompt for it.
import { get, put, post, step, log } from "./lib.mjs";
import { STAFF } from "./cast.mjs";
import { buildPlan, addD } from "./om.mjs";

const S = "latereasons";

// Deterministic, and it does not touch the shared random sequence the other sections use.
const hash = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const weighted = (list, h) => {
  const total = list.reduce((n, x) => n + x[1], 0);
  let r = h % total;
  for (const [name, w] of list) { if (r < w) return name; r -= w; }
  return list[0][0];
};

const KNOCK = "Knock-on from an earlier step";
const MIX = [
  [/tech pack|costing|approval|pps|fit|seal|lab dip|submission|pattern|sample/i, [["Customer approval late", 5], ["Sample or fit rejected", 2], ["Pattern rework", 2], [KNOCK, 3]]],
  [/fabric|material|trims|label|shipping|ship/i, [["Material late from supplier", 5], ["Trims late", 3], ["Transport or booking delay", 2], [KNOCK, 2]]],
  [/cut|marking|sew|online|offline|production|exam|pack/i, [["Line capacity full", 4], ["Machine breakdown", 2], ["Labour shortage", 2], ["Quality failure or rework", 1], [KNOCK, 3]]],
];
const OTHER = [[KNOCK, 3], ["Line capacity full", 1], ["Customer approval late", 1], ["Transport or booking delay", 1]];

const NOTE = {
  "Customer approval late": "Customer took longer than agreed to approve.",
  "Sample or fit rejected": "Sample failed the fit check and was resubmitted.",
  "Pattern rework": "Pattern changed after the first sample.",
  "Material late from supplier": "Supplier delivered after the confirmed date.",
  "Trims late": "Labels and trims arrived after the cut date.",
  "Transport or booking delay": "Carrier booking moved by the transporter.",
  "Line capacity full": "All lines were committed to earlier orders.",
  "Machine breakdown": "A machine was down for most of a shift.",
  "Labour shortage": "Absenteeism left the line short of operators.",
  "Quality failure or rework": "Rework was needed before the step could close.",
  [KNOCK]: "Follows from an earlier step that finished late.",
};
const OWNER = {
  "Customer approval late": "Merchandiser", "Sample or fit rejected": "Technical", "Pattern rework": "Technical",
  "Material late from supplier": "Buyer", "Trims late": "Buyer", "Transport or booking delay": "Despatch",
  "Line capacity full": "Planner", "Machine breakdown": "Maintenance", "Labour shortage": "Production manager",
  "Quality failure or rework": "Quality",
};
const PLAN = {
  "Customer approval late": "Agree a fixed approval turnaround with the customer buyer.",
  "Sample or fit rejected": "Check the fit block against the specification before sending.",
  "Pattern rework": "Review the pattern with the customer comments before the next sample.",
  "Material late from supplier": "Confirm the ship date weekly and move the order up the supplier's list.",
  "Trims late": "Order trims with the fabric, not after.",
  "Transport or booking delay": "Book the carrier when the order is confirmed.",
  "Line capacity full": "Hold a line for rush work and review the plan each morning.",
  "Machine breakdown": "Add the machine to the service schedule.",
  "Labour shortage": "Cross-train two operators for the missing skill.",
  "Quality failure or rework": "Add an inline check at the failing operation.",
};

const dayPlus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

export async function seed() {
  const detail = await get("/om/cp-details");
  const have = (detail.steps || []).filter((x) => x.lateReason).length;
  if (have >= 25 && !process.env.FORCE) { log(S, `${have} late steps already have a reason, skipping`); return; }
  const known = new Set((detail.steps || []).filter((x) => x.lateReason).map((x) => x.orderId + "|" + x.stepKey));

  const cfg = await get("/om/config");
  const keyOf = {};
  for (const s of cfg.steps || []) keyOf[s.name] = { key: s.key, stage: s.stem || "Other" };

  const orderOf = {};
  for (const x of detail.orders || []) orderOf[x.orderId] = x;
  const orders = await get("/om/orders");
  let given = 0, actions = 0, left = 0;
  await step(S, "a reason on most steps that finished late, and an owner and plan on some", async () => {
    for (const o of orders) {
      const id = String(o.id);
      const r = await get(`/om/job-steps/${id}`, { allowFail: true });
      const steps = (r && r.data ? r.data : r)?.steps || [];
      // The same plan the job page draws: lead days back from the delivery date, so a step is late when it finished after this date.
      const od = orderOf[id] || {};
      const T = o.deliveryDate ? buildPlan({ repeat: !!od.isRepeat, pd: Number(od.productionDays) || 0 }).targets(String(o.deliveryDate).slice(0, 10)) : {};
      for (const st of steps) {
        const meta = keyOf[st.name];
        if (!meta || !st.actual || !T[meta.key] || st.actual <= T[meta.key]) continue;
        const ref = id + "|" + meta.key;
        if (known.has(ref)) continue;
        const h = hash(ref);
        if (h % 8 === 0) { left++; continue; }
        const group = MIX.find(([re]) => re.test(st.name));
        const reason = weighted(group ? group[1] : OTHER, h >>> 3);
        await put(`/om/cp-details/step/${id}/${meta.key}`, { lateReason: reason, lateNotes: NOTE[reason] });
        given++;
        if (reason !== KNOCK && h % 3 === 0 && OWNER[reason]) {
          const overdue = (h >>> 5) % 4 === 0;
          await post("/om/quality/actions", {
            orderId: id, orderNo: String(o.orderNo || ""), client: String(o.client || ""), stage: meta.stage, stepKey: meta.key, sourceDate: T[meta.key],
            problem: "Late: " + reason + " - " + NOTE[reason], solution: PLAN[reason] || "", owner: STAFF[h % STAFF.length] + " (" + OWNER[reason] + ")",
            due: overdue ? dayPlus(-3 - (h % 5)) : dayPlus(4 + (h % 12)), source: "late-step", sourceRef: ref,
          });
          actions++;
        }
      }
    }
  });
  log(S, `     ${given} reasons given, ${actions} actions with an owner and a plan, ${left} left without a reason`);
}
