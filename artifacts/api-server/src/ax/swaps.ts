// "Run this one first and save a changeover": looks at each machine's waiting jobs and says where two neighbours are better the other way round.
// Only a suggestion: nothing is moved. A swap is left out if it would make any job later than it may be.
import { addDays, saDay, swapSavings, noneLater } from "@workspace/production-calc/antex";
import { query } from "../lib/pg";
import { loadCtx, simulate, toSim, cordEnds, changeoverFor, type SimJob } from "./engine";
import { settingNum } from "./util";

const WAITING = new Set(["draft", "planned", "ready"]);
const MIN_SAVING = 30; // minutes; less than this is inside the guesswork of a changeover time

export async function swapHints(dept: string) {
  const ctx = await loadCtx(), packDays = settingNum(ctx.st, "packLeadDays", 1);
  const rows = (await query(`SELECT j.*, to_char(j.due, 'YYYY-MM-DD') AS due_day FROM ax_jobs j WHERE ($1::text = '' OR j.dept = $1) AND j.machine <> '' AND j.status IN ('draft','planned','ready','running','stopped') ORDER BY j.machine, j.seq, j.id`, [dept])) as any[];
  const byDept = new Map<string, any[]>(); for (const r of rows) byDept.set(r.dept, [...(byDept.get(r.dept) || []), r]);
  const hints: any[] = [];
  for (const [d, list] of byDept) {
    const sims = list.map((r) => toSim(r, ctx));
    let base = simulate(ctx, sims, d); const cords = await cordEnds((s, p) => query(s, p as unknown[]), sims, base); if (cords.size) base = simulate(ctx, sims, d, new Map(), new Map(), cords);
    const ready = (res: typeof base, id: number) => addDays(saDay(res.get(id)!.end), packDays);
    const chains = new Map<string, any[]>(); for (const r of list) if (r.kind === "main") chains.set(r.machine, [...(chains.get(r.machine) || []), r]);
    for (const [machine, chain] of chains) {
      const first = chain.findIndex((r) => WAITING.has(r.status)); if (first < 0) continue;
      const queue = chain.slice(first); if (queue.length < 2 || queue.some((r) => !WAITING.has(r.status) || Number(r.lane) !== Number(queue[0].lane) || Number(r.heads) !== Number(queue[0].heads))) continue;
      const before = first ? chain[first - 1].product_code : "";
      const saved = swapSavings(before, queue.map((r) => r.product_code), (a, b) => changeoverFor(ctx, a, b, d, machine).minutes);
      for (const i of saved.map((_, k) => k).filter((k) => saved[k] >= MIN_SAVING).sort((a, b) => saved[b] - saved[a] || b - a)) { // on a tie the later pair: what runs next stays put
        const a = queue[i], b = queue[i + 1];
        const swapped: SimJob[] = sims.map((s) => (s.id === a.id ? { ...s, seq: Number(b.seq) } : s.id === b.id ? { ...s, seq: Number(a.seq) } : s));
        const after = simulate(ctx, swapped, d, new Map(), new Map(), cords);
        if (!noneLater(list.filter((r) => r.kind === "main").map((r) => ({ before: ready(base, r.id), after: ready(after, r.id), due: r.due_day })))) continue;
        const brief = (r: any) => ({ id: r.id, no: r.no, product: r.product_code });
        hints.push({ machine, dept: d, savedMin: saved[i], first: brief(a), second: brief(b) });
        break; // one suggestion a machine: after it is taken the rest changes
      }
    }
  }
  return { hints: hints.sort((a, b) => b.savedMin - a.savedMin).slice(0, 5), total: hints.length };
}
