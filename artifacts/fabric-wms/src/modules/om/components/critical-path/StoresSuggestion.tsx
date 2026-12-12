import { useEffect, useState } from "react";

type StoresJob = { jobNo?: string; orderNo?: string; status?: string; issuedAt?: string; closedAt?: string; actualUnitsCut?: number };

const dmy = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? m[3] + "/" + m[2] + "/" + m[1] : s;
};
const day = (iso?: string) => (iso ? String(iso).slice(0, 10) : "");

// What the stores job for this order says in the Material Management System: when the fabric was issued to cutting
// ("material") and when the job was closed after cutting ("cut"). It only suggests. Nothing is written until somebody
// presses the button, the same as the Production Robot dates.
export function StoresSuggestion({ orderNo, kind, current, onUse, className = "" }: { orderNo: string; kind: "material" | "cut"; current?: string | null; onUse: (day: string) => void; className?: string }) {
  const [job, setJob] = useState<StoresJob | null>(null);

  useEffect(() => {
    let gone = false;
    fetch("/api/jobs", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((list: StoresJob[] | null) => {
        if (gone || !Array.isArray(list)) return;
        const want = String(orderNo).trim().toLowerCase();
        const mine = list.filter((j) => String(j.orderNo || "").trim().toLowerCase() === want && (kind === "material" ? j.issuedAt : j.closedAt));
        mine.sort((a, b) => String((kind === "material" ? b.issuedAt : b.closedAt) || "").localeCompare(String((kind === "material" ? a.issuedAt : a.closedAt) || "")));
        setJob(mine[0] || null);
      })
      .catch(() => undefined);
    return () => { gone = true; };
  }, [orderNo, kind]);

  if (!job) return null;
  const d = day(kind === "material" ? job.issuedAt : job.closedAt);
  if (!d) return null;
  const text =
    kind === "material"
      ? "Stores: fabric for job " + (job.jobNo || "") + " was issued on " + dmy(d)
      : "Stores: job " + (job.jobNo || "") + " was closed on " + dmy(d) + (job.actualUnitsCut ? ", " + job.actualUnitsCut + " units cut" : "");
  const same = !!current && day(current) === d;
  return (
    <div className={"flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900 " + className} data-testid={"stores-" + kind}>
      <span>{text}</span>
      {!same && (
        <button type="button" className="rounded border border-amber-400 bg-white px-1.5 py-0.5 font-medium hover:bg-amber-100" onClick={() => onUse(d)}>
          {kind === "material" ? "Mark Material ready" : "Use " + dmy(d)}
        </button>
      )}
      {same && <span className="text-green-800">Same as the date entered</span>}
    </div>
  );
}
