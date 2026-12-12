// AQL sampling (ISO 2859-1, the same as ANSI Z1.4): single sampling, normal inspection, general inspection level II. Only the two AQLs on the customer audit form
// (2.5 for major defects, 4.0 for minor) are built in. The same numbers are used by the inspection form in the web app and by the AQL audits on the server.

const LEVEL_II: [number, string][] = [[8, "A"], [15, "B"], [25, "C"], [50, "D"], [90, "E"], [150, "F"], [280, "G"], [500, "H"], [1200, "J"], [3200, "K"], [10000, "L"], [35000, "M"], [150000, "N"], [500000, "P"], [Infinity, "Q"]];
const SAMPLE_OF: Record<string, number> = { A: 2, B: 3, C: 5, D: 8, E: 13, F: 20, G: 32, H: 50, J: 80, K: 125, L: 200, M: 315, N: 500, P: 800, Q: 1250 };
const PLAN: Record<number, [number, number][]> = {
  2.5: [[13, 0], [20, 1], [32, 2], [50, 3], [80, 5], [125, 7], [200, 10], [315, 14], [500, 21]],
  4: [[8, 0], [13, 1], [20, 2], [32, 3], [50, 5], [80, 7], [125, 10], [200, 14], [315, 21]],
};
export const AQL_CHOICES = [2.5, 4];

export function aqlPlan(lot: number, aql: number): { code: string; sample: number; ac: number } {
  const row = LEVEL_II.find(([max]) => lot <= max) || LEVEL_II[LEVEL_II.length - 1];
  const code = row[1];
  const want = SAMPLE_OF[code];
  const plan = PLAN[aql] || PLAN[4];
  let pick = plan.find(([n]) => n === want);
  if (!pick) pick = want < plan[0][0] ? plan[0] : plan[plan.length - 1];
  return { code, sample: Math.min(pick[0], Math.max(lot, 0)), ac: pick[1] };
}

export type AqlPlan = { lot: number; code: string; sample: number; majorAql: number; minorAql: number; acMajor: number; acMinor: number };

/** The sample size and accept numbers for a lot. One sample for the whole audit: the larger of the two plans, each accept number read at that size. */
export function newAqlPlan(lot: number, majorAql = 2.5, minorAql = 4): AqlPlan {
  const mj = aqlPlan(lot, majorAql);
  const mn = aqlPlan(lot, minorAql);
  const sample = Math.max(mj.sample, mn.sample);
  const acAt = (aql: number, own: number) => {
    const plan = PLAN[aql] || PLAN[4];
    const hit = [...plan].reverse().find(([n]) => n <= sample);
    return sample === own || !hit ? own : hit[1];
  };
  return { lot, code: mj.code, sample, majorAql, minorAql, acMajor: acAt(majorAql, mj.ac), acMinor: acAt(minorAql, mn.ac) };
}

/** Pass only with no critical defect, majors within their accept number and minors within theirs. */
export function aqlResult(plan: AqlPlan, found: { critical: number; major: number; minor: number }): "pass" | "fail" {
  return plan.sample > 0 && found.critical === 0 && found.major <= plan.acMajor && found.minor <= plan.acMinor ? "pass" : "fail";
}
