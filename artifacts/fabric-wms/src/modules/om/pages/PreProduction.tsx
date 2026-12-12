import { omFetch } from "@/modules/om/lib/omFetch";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { format, startOfMonth, startOfYear } from "date-fns";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { useConfig } from "@/modules/om/hooks/use-config";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid, LabelList,
} from "recharts";

const TEAL = "#1b6a66";
const SLATE = "#475569";
const AMBER = "#d99306";
const ALERT = "#c0322b";

async function getJson(url: string) {
  const r = await omFetch(url, { credentials: "include" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

type Month = { month: string; fit: number | null; pps: number | null; fitN: number; ppsN: number; fitResub: number; ppsResub: number };

/**
 * First-time-through (FTT) comes from the Fit and PPS outcomes recorded on the Critical Path tab.
 * The first submission of each stage per order counts once, by the month of its actual date.
 * A resubmission is counted for every Resubmission outcome.
 */
function usePreProdStats() {
  const { data: cfg } = useConfig();
  const { data: actuals = [] } = useQuery<any[]>({ queryKey: ["/api/critical-path"], queryFn: () => getJson("/api/critical-path") });
  const { data: details } = useQuery<any>({ queryKey: ["/api/cp-details"], queryFn: () => getJson("/api/cp-details") });
  return useMemo(() => {
    const year = String(new Date().getFullYear());
    const allSteps = cfg ? [...cfg.steps, ...Object.values(cfg.versions || {}).flat()] : [];
    const steps = allSteps.filter((s) => s.needsOutcome);
    const firstKey: Record<string, string> = {};
    for (const s of steps) if (!firstKey[s.stem.toLowerCase()]) firstKey[s.stem.toLowerCase()] = s.key;
    const dateOf = new Map<string, string>();
    for (const a of actuals) if (a.actualDate) dateOf.set(a.orderId + "|" + a.stepKey, String(a.actualDate));
    const m: Record<string, { fitPass: number; fitN: number; ppsPass: number; ppsN: number; fitResub: number; ppsResub: number }> = {};
    const bucket = (k: string) => (m[k] ||= { fitPass: 0, fitN: 0, ppsPass: 0, ppsN: 0, fitResub: 0, ppsResub: 0 });
    let recorded = 0;
    for (const d of (details?.steps || []) as any[]) {
      if (!d.outcome) continue;
      const base = String(d.stepKey).split("~")[0];
      const st = steps.find((s) => s.key === base);
      if (!st) continue;
      const stage = st.stem.toLowerCase();
      if (stage !== "fit" && stage !== "pps") continue;
      const date = dateOf.get(d.orderId + "|" + d.stepKey);
      if (!date || !date.startsWith(year)) continue;
      const b = bucket(date.slice(0, 7));
      recorded++;
      if (d.outcome === "fail" || d.outcome === "resubmit") stage === "fit" ? b.fitResub++ : b.ppsResub++;
      if (d.stepKey === firstKey[stage]) {
        if (stage === "fit") { b.fitN++; if (d.outcome === "pass") b.fitPass++; }
        else { b.ppsN++; if (d.outcome === "pass") b.ppsPass++; }
      }
    }
    const now = new Date();
    const months: Month[] = [];
    for (let i = 0; i <= now.getMonth(); i++) {
      const key = year + "-" + String(i + 1).padStart(2, "0");
      const b = m[key];
      months.push({
        month: format(new Date(now.getFullYear(), i, 1), "MMM"),
        fit: b && b.fitN ? Math.round((b.fitPass / b.fitN) * 100) : null,
        pps: b && b.ppsN ? Math.round((b.ppsPass / b.ppsN) * 100) : null,
        fitN: b?.fitN || 0, ppsN: b?.ppsN || 0, fitResub: b?.fitResub || 0, ppsResub: b?.ppsResub || 0,
      });
    }
    return { months, recorded };
  }, [cfg, actuals, details]);
}

const pct = (v: number | null) => (v === null ? "-" : (Number.isInteger(v) ? v : v.toFixed(1)) + "%");
const weighted = (rows: Month[], k: "fit" | "pps") => {
  const n = rows.reduce((s, r) => s + (k === "fit" ? r.fitN : r.ppsN), 0);
  if (!n) return null;
  const pass = rows.reduce((s, r) => s + (((r[k] ?? 0) / 100) * (k === "fit" ? r.fitN : r.ppsN)), 0);
  return Math.round((pass / n) * 1000) / 10;
};

function FttCard({ title, colour, ytd, month, monthLabel, sub }: { title: string; colour: string; ytd: number | null; month: number | null; monthLabel: string; sub: string }) {
  const diff = ytd !== null && month !== null ? Math.round((month - ytd) * 10) / 10 : null;
  return (
    <Card className="">
      <CardContent className="pt-4 pb-4 px-4">
        <div className="text-sm font-medium text-muted-foreground mb-3">{title}</div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="text-[11px] text-muted-foreground font-semibold">YTD average</div>
            <div className="text-3xl font-semibold font-display mt-1">{pct(ytd)}</div>
            <div className="text-xs text-muted-foreground mt-1">{sub}</div>
          </div>
          <div>
            <div className="text-[11px] text-muted-foreground font-semibold">Month ({monthLabel})</div>
            <div className="text-3xl font-semibold font-display mt-1">{pct(month)}</div>
            {diff !== null && (
              <div className={"text-xs mt-1 " + (diff >= 0 ? "text-green-700" : "text-red-700")}>
                {diff >= 0 ? "+" : ""}{diff} pts vs YTD
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function CountCard({ title, colour, ytd, month, monthLabel, ytdSub, monthSub }: {
  title: string; colour: string; ytd: number; month: number; monthLabel: string; ytdSub?: string; monthSub?: string;
}) {
  return (
    <Card className="">
      <CardContent className="pt-4 pb-4 px-4">
        <div className="text-sm font-medium text-muted-foreground mb-3">{title}</div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="text-[11px] text-muted-foreground font-semibold">YTD total</div>
            <div className="text-3xl font-semibold font-display mt-1">{ytd.toLocaleString()}</div>
            {ytdSub && <div className="text-xs text-muted-foreground mt-1">{ytdSub}</div>}
          </div>
          <div>
            <div className="text-[11px] text-muted-foreground font-semibold">Month ({monthLabel})</div>
            <div className="text-3xl font-semibold font-display mt-1">{month.toLocaleString()}</div>
            {monthSub && <div className="text-xs text-muted-foreground mt-1">{monthSub}</div>}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export default function PreProduction() {
  const { data: orders = [] } = useOrders();
  const { months, recorded } = usePreProdStats();
  const latest = months[months.length - 1];
  const fitYtd = weighted(months, "fit");
  const ppsYtd = weighted(months, "pps");
  const fitResubYtd = months.reduce((s, m) => s + m.fitResub, 0);
  const ppsResubYtd = months.reduce((s, m) => s + m.ppsResub, 0);
  const fitN = months.reduce((s, m) => s + m.fitN, 0);
  const ppsN = months.reduce((s, m) => s + m.ppsN, 0);

  // Order cancellations: orders with status "Cancelled", by required delivery date
  const now = new Date();
  const ytdKey = format(startOfYear(now), "yyyy-MM-dd");
  const monthKey = format(startOfMonth(now), "yyyy-MM-dd");
  const cancelled = (orders as any[]).filter((o) => o.status === "Cancelled" && o.deliveryDate);
  const cancYtd = cancelled.filter((o) => String(o.deliveryDate) >= ytdKey);
  const cancMonth = cancelled.filter((o) => String(o.deliveryDate) >= monthKey);
  const units = (list: any[]) => list.reduce((s, o) => s + (Number(o.orderedQuantity) || 0), 0);

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Pre-Production</h1>
        <p className="text-muted-foreground text-sm mt-1">First-time-through performance for fit and PPS submissions, by month. Figures come from the outcomes recorded on the Critical Path tab.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <FttCard title="Fit FTT %" colour={TEAL} ytd={fitYtd} month={latest?.fit ?? null} monthLabel={latest?.month ?? "-"} sub={fitN + " first submissions this year"} />
        <FttCard title="PPS FTT %" colour={SLATE} ytd={ppsYtd} month={latest?.pps ?? null} monthLabel={latest?.month ?? "-"} sub={ppsN + " first submissions this year"} />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <CountCard
          title="Resubmissions" colour={AMBER}
          ytd={fitResubYtd + ppsResubYtd} month={(latest?.fitResub ?? 0) + (latest?.ppsResub ?? 0)} monthLabel={latest?.month ?? "-"}
          ytdSub={"Fit " + fitResubYtd + " | PPS " + ppsResubYtd} monthSub={"Fit " + (latest?.fitResub ?? 0) + " | PPS " + (latest?.ppsResub ?? 0)}
        />
        <CountCard
          title="Order cancellations" colour={ALERT}
          ytd={cancYtd.length} month={cancMonth.length} monthLabel={format(now, "MMM")}
          ytdSub={units(cancYtd).toLocaleString() + " units"} monthSub={units(cancMonth).toLocaleString() + " units"}
        />
      </div>

      <div>
        <h3 className="text-xs text-muted-foreground font-semibold mb-3">Fit FTT % and PPS FTT % by month</h3>
        <Card>
          <CardContent className="pt-6">
            {recorded === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                No fit or PPS results have been recorded this year. Choose an approval status on the Fit or PPS approval step on the Critical Path tab, with its actual date, and this chart will fill in.
              </p>
            ) : (
              <ResponsiveContainer width="100%" height={320}>
                <BarChart data={months} margin={{ top: 20, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="month" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tickFormatter={(v: any) => v + "%"} tick={{ fontSize: 12 }} axisLine={false} tickLine={false} width={44} />
                  <Tooltip formatter={(v: any) => v + "%"} />
                  <Legend />
                  <Bar dataKey="fit" name="Fit FTT %" fill={TEAL} radius={[4, 4, 0, 0]}><LabelList dataKey="fit" position="top" style={{ fontSize: 10 }} /></Bar>
                  <Bar dataKey="pps" name="PPS FTT %" fill={SLATE} radius={[4, 4, 0, 0]}><LabelList dataKey="pps" position="top" style={{ fontSize: 10 }} /></Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
