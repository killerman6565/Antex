import { useEffect, useState } from "react";

type Progress = { sewn: number; firstDay: string; lastDay: string; reachedDay: string };

const dmy = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? m[3] + "/" + m[2] + "/" + m[1] : s;
};

// Beside the Sewing start and Sewing end steps: what the Production Robot recorded for this order, with a button to use it.
// It only suggests. Nothing is written until somebody presses the button, because the delivery predictions and the on-time
// and in-full figures depend on these dates.
export function RobotDate({ orderId, qty, kind, current, onUse }: { orderId: string; qty: number; kind: "start" | "end"; current: string | null; onUse: (day: string) => void }) {
  const [p, setP] = useState<Progress | null>(null);

  useEffect(() => {
    let gone = false;
    fetch("/api/robot/ext/order-progress?orderId=" + encodeURIComponent(orderId) + "&qty=" + encodeURIComponent(String(qty || 0)))
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!gone && j) setP(j); })
      .catch(() => undefined);
    return () => { gone = true; };
  }, [orderId, qty]);

  if (!p || !(p.sewn > 0)) return null;
  const day = kind === "start" ? p.firstDay : p.reachedDay;
  const text =
    kind === "start"
      ? "Production Robot: first output on " + dmy(p.firstDay)
      : day
        ? "Production Robot: " + p.sewn + " of " + qty + " sewn, quantity reached on " + dmy(day)
        : "Production Robot: " + p.sewn + " of " + qty + " sewn so far (not finished)";
  return (
    <div className="flex flex-wrap items-center gap-2 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900" data-testid={"robot-date-" + kind}>
      <span>{text}</span>
      {day && day !== current && (
        <button type="button" className="rounded border border-amber-400 bg-white px-1.5 py-0.5 font-medium hover:bg-amber-100" onClick={() => onUse(day)}>
          Use {dmy(day)}
        </button>
      )}
      {day && day === current && <span className="text-green-800">Same as the date entered</span>}
    </div>
  );
}
