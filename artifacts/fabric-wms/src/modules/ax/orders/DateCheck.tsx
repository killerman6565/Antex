import { useEffect, useState } from "react";
import { Btn } from "@/components/erp";
import { axApi, send, fmtNum, fmtQty, dueDay } from "../shared";

// "Can we take this order, and by when?" The server puts the line in the queue, runs the real planner and rolls it back, so the date includes what is already waiting.
type Answer = {
  ready: string | null; meets: boolean | null; fromStockM: number; toMakeM: number; away: { place: string; metres: number }[]; start: string | null;
  machines: { code: string; ahead: number }[]; yarn: { hasRecipe: boolean; short: { code: string; name: string; shortKg: number; onOrderKg: number; expected: string | null }[] };
  pushes: { no: string; customer: string; due: string | null }[]; pushCount?: number; estimate: boolean; cannot: string;
};

export function DateCheck({ product, metres, due, lenCm }: { product: string; metres: number; due: string; lenCm?: number | null }) {
  const [a, setA] = useState<Answer | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  useEffect(() => { setA(null); setErr(""); }, [product, metres, due]); // a changed line makes the old answer wrong
  const check = async () => {
    setBusy(true); setErr("");
    try { setA(await axApi<Answer>("/plan/promise", send("POST", { product, metres, due: due || null }))); } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };
  if (!product || !(metres > 0)) return null;
  const q = (m: number) => fmtQty(m, lenCm);
  const short = a?.yarn.short || [];
  return (
    <div className="mt-1">
      <Btn kind="plain" type="button" onClick={check} disabled={busy}>{busy ? "Working it out..." : "Check the date"}</Btn>
      {err && <p className="mt-1 text-sm text-red-700">{err}</p>}
      {a && (
        <div role="status" className={"mt-1 rounded-md border px-2 py-1 text-sm " + (a.cannot || a.meets === false || short.length ? "border-amber-300 bg-amber-50" : "border-green-300 bg-green-50")} data-testid="date-check">
          <p className="font-semibold">
            {a.cannot ? "Cannot be planned: " + a.cannot
              : a.meets === false ? "Not by " + dueDay(due) + ". Earliest it can leave: " + dueDay(a.ready) + (a.estimate ? " (est.)" : "") + "."
              : "Can leave " + dueDay(a.ready) + (a.estimate ? " (est.)" : "") + (a.meets ? ", in time." : ".")}
          </p>
          <ul className="list-disc pl-5 text-gray-800">
            {a.fromStockM > 0 && <li>{q(a.fromStockM)} from stock here now.</li>}
            {a.away.map((w) => <li key={w.place}>{q(w.metres)} is at {w.place} and is not counted above.</li>)}
            {a.toMakeM > 0 && a.start && <li>{q(a.toMakeM)} to make from {dueDay(a.start)} on {a.machines.map((m) => m.code + (m.ahead ? " (after " + m.ahead + (m.ahead === 1 ? " job" : " jobs") + ")" : "")).join(", ")}. The queue, changeovers and warping or winding are counted.</li>}
            {short.map((s) => <li key={s.code}>Short of {s.name}: {fmtNum(s.shortKg, 1)} kg. {s.onOrderKg > 0 ? fmtNum(s.onOrderKg, 1) + " kg on order" + (s.expected ? ", first due " + dueDay(s.expected) : ", no date given") + "." : "Nothing on order."} The date assumes it arrives in time.</li>)}
            {a.toMakeM > 0 && !a.yarn.hasRecipe && <li>This product has no recipe, so the yarn has not been checked.</li>}
            {(a.pushCount || 0) > 0 && <li>Booking it would make {a.pushCount} waiting {a.pushCount === 1 ? "job" : "jobs"} miss their date: {a.pushes.map((p) => p.no + " (" + p.customer + ")").join(", ")}.</li>}
          </ul>
          <p className="text-xs text-gray-600">Worked out just now. Nothing was saved.</p>
        </div>
      )}
    </div>
  );
}

