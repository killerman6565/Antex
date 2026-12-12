import { useMemo, useState } from "react";
import { Link } from "wouter";
import { format, parseISO } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useQualityActions } from "@/modules/om/hooks/use-quality";
import { KNOCK_ON_REASON } from "@/modules/om/lib/lateReasons";
import { LateAction, lateRef } from "@/modules/om/components/critical-path/LateAction";

// One row for each critical path step that is overdue now (target date passed, no actual date yet) or was finished late.
export type LateRow = {
  orderId: string;
  orderNo: string;
  client: string;
  style: string;
  stepKey: string;
  stepName: string;
  stage: string;
  target: string;
  actual: string | null;
  daysLate: number;
  open: boolean;
  reason: string | null;
  notes: string | null;
};

const fmt = (s: string | null | undefined) => (s ? format(parseISO(s), "d MMM yyyy") : "-");
const sel = "h-8 rounded-md border border-input bg-background px-2 text-sm";
const NO_REASON = "No reason yet";

export function LateView({ rows }: { rows: LateRow[] }) {
  const { data: actions = [] } = useQualityActions();
  const [show, setShow] = useState<"recent" | "open" | "all">("recent");
  const [rootOnly, setRootOnly] = useState(false);
  const [client, setClient] = useState("");
  const [expanded, setExpanded] = useState<string>("");

  const today = format(new Date(), "yyyy-MM-dd");
  const recentFrom = format(new Date(Date.now() - 60 * 86400000), "yyyy-MM-dd");
  const actionOf = useMemo(() => {
    const m: Record<string, (typeof actions)[number]> = {};
    for (const a of actions) if (a.source === "late-step") m[a.sourceRef || ""] = a;
    return m;
  }, [actions]);

  const clients = useMemo(() => Array.from(new Set(rows.map((r) => r.client).filter(Boolean))).sort(), [rows]);
  const shown = useMemo(
    () =>
      rows
        .filter((r) => (show === "open" ? r.open : show === "recent" ? r.open || r.target >= recentFrom : true))
        .filter((r) => !client || r.client === client)
        .filter((r) => !rootOnly || r.reason !== KNOCK_ON_REASON)
        .sort((a, b) => b.daysLate - a.daysLate),
    [rows, show, client, rootOnly, recentFrom],
  );

  const overdueNow = shown.filter((r) => r.open).length;
  const needReason = shown.filter((r) => !r.open && !r.reason).length;
  const openActions = Object.values(actionOf).filter((a) => a.status === "open");
  const actionsOverdue = openActions.filter((a) => a.due && a.due < today).length;

  // Each late step counts once, under the reason it was given. Knock-on reasons are counted separately, not as a root cause.
  const byReason = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of shown) if (!r.open) m[r.reason || NO_REASON] = (m[r.reason || NO_REASON] || 0) + 1;
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [shown]);

  // The last eight weeks: how many steps were finished late each week, split into root causes and knock-on delays.
  const weekly = useMemo(() => {
    const monday = (s: string) => {
      const d = parseISO(s);
      const back = (d.getDay() + 6) % 7;
      return format(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back), "yyyy-MM-dd");
    };
    const thisWeek = monday(today);
    const base = parseISO(thisWeek);
    const weeks: { week: string; root: number; knock: number }[] = [];
    for (let i = 7; i >= 0; i--) weeks.push({ week: format(new Date(base.getFullYear(), base.getMonth(), base.getDate() - 7 * i), "yyyy-MM-dd"), root: 0, knock: 0 });
    for (const r of rows) {
      if (r.open || !r.actual) continue;
      if (client && r.client !== client) continue;
      const w = weeks.find((x) => x.week === monday(r.actual!));
      if (!w) continue;
      if (r.reason === KNOCK_ON_REASON) w.knock++;
      else w.root++;
    }
    return weeks;
  }, [rows, client, today]);
  const weekMax = Math.max(1, ...weekly.map((w) => w.root + w.knock));

  const LIMIT = 200;

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Late orders and actions</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Every critical path step that is overdue now or was finished late, with the reason given and what is being done about it. Give a late step a reason on its order's critical path, then set an owner, a plan and a date here or there.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Overdue now</div><div className="text-2xl font-semibold text-red-700">{overdueNow}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Finished late, no reason yet</div><div className="text-2xl font-semibold">{needReason}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Open actions</div><div className="text-2xl font-semibold">{openActions.length}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">Actions past their date</div><div className="text-2xl font-semibold text-red-700">{actionsOverdue}</div></CardContent></Card>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <select className={sel} value={show} onChange={(e) => setShow(e.target.value as any)}>
          <option value="recent">Overdue now, and late in the last 60 days</option>
          <option value="open">Overdue now only</option>
          <option value="all">Everything</option>
        </select>
        <select className={sel} value={client} onChange={(e) => setClient(e.target.value)}>
          <option value="">All customers</option>
          {clients.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={rootOnly} onChange={(e) => setRootOnly(e.target.checked)} />
          Root causes only (hide knock-on delays)
        </label>
      </div>

      {byReason.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Late steps by reason</CardTitle></CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {byReason.map(([reason, n]) => (
                <span key={reason} className={"rounded-full border px-3 py-1 text-xs " + (reason === KNOCK_ON_REASON ? "bg-muted text-muted-foreground" : reason === NO_REASON ? "border-red-300 bg-red-50 text-red-800" : "bg-background")}>
                  {reason}: <b>{n}</b>
                </span>
              ))}
            </div>
            {!rootOnly && byReason.some(([r]) => r === KNOCK_ON_REASON) && (
              <div className="mt-2 text-xs text-muted-foreground">Knock-on steps were late only because an earlier step was. Tick Root causes only to count each delay once.</div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Steps finished late, by week</CardTitle></CardHeader>
        <CardContent>
          <div className="flex items-end gap-2" style={{ height: 96 }}>
            {weekly.map((w) => (
              <div key={w.week} className="flex flex-1 flex-col items-center justify-end" title={w.root + " root causes, " + w.knock + " knock-on"}>
                <div className="text-xs text-muted-foreground">{w.root + w.knock || ""}</div>
                <div className="flex w-full flex-col justify-end" style={{ height: Math.round(((w.root + w.knock) / weekMax) * 64) }}>
                  <div className="w-full bg-muted-foreground/30" style={{ flex: w.knock }} />
                  <div className="w-full bg-red-600" style={{ flex: w.root }} />
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">{format(parseISO(w.week), "d MMM")}</div>
              </div>
            ))}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">Weeks start on Monday. Red is a root cause, grey a knock-on delay.</div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs  text-muted-foreground">
              <tr>
                <th className="p-2">Order</th><th className="p-2">Step</th><th className="p-2">Target</th><th className="p-2 text-right">Days late</th>
                <th className="p-2">Reason</th><th className="p-2">Owner</th><th className="p-2">Action</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && <tr><td className="p-4 text-muted-foreground" colSpan={7}>Nothing is late for these filters.</td></tr>}
              {shown.slice(0, LIMIT).map((r) => {
                const key = lateRef(r.orderId, r.stepKey);
                const a = actionOf[key];
                const isOpen = expanded === key;
                return (
                  <tr key={key} className="border-b align-top last:border-0">
                    <td className="p-2">
                      <Link href={"/critical-path?order=" + encodeURIComponent(r.orderId)} className="font-medium underline">{r.orderNo || r.orderId}</Link>
                      <div className="text-xs text-muted-foreground">{r.client}{r.style ? " | " + r.style : ""}</div>
                    </td>
                    <td className="p-2">{r.stepName}<div className="text-xs text-muted-foreground">{r.open ? "Not done yet" : "Done " + fmt(r.actual)}</div></td>
                    <td className="p-2 whitespace-nowrap">{fmt(r.target)}</td>
                    <td className={"p-2 text-right font-semibold " + (r.open ? "text-red-700" : "")}>{r.daysLate}</td>
                    <td className="p-2">
                      {r.open ? <span className="text-xs text-muted-foreground">Asked when the date is entered</span> : r.reason ? (
                        <><span className={r.reason === KNOCK_ON_REASON ? "text-muted-foreground" : ""}>{r.reason}</span>{r.notes ? <div className="text-xs text-muted-foreground">{r.notes}</div> : null}</>
                      ) : (
                        <Link href={"/critical-path?order=" + encodeURIComponent(r.orderId)} className="text-xs text-red-700 underline">Reason needed</Link>
                      )}
                    </td>
                    <td className="p-2">{a ? a.owner || "-" : "-"}</td>
                    <td className="p-2">
                      {r.open ? null : r.reason ? (
                        <>
                          <button type="button" className="text-xs underline" onClick={() => setExpanded(isOpen ? "" : key)}>
                            {a ? (a.status === "closed" ? "Closed" : (a.solution || "Open") + (a.due ? " by " + fmt(a.due) : "")) : "Set up"}
                          </button>
                        </>
                      ) : null}
                    </td>
                  </tr>
                );
              }).flatMap((tr, i) => {
                const r = shown[i];
                const key = lateRef(r.orderId, r.stepKey);
                if (expanded !== key || r.open || !r.reason) return [tr];
                return [
                  tr,
                  <tr key={key + ":edit"} className="border-b bg-muted/20">
                    <td className="p-2" colSpan={7}>
                      <LateAction t={{ orderId: r.orderId, orderNo: r.orderNo, client: r.client, stepKey: r.stepKey, stage: r.stage, targetDate: r.target, reason: r.reason, notes: r.notes }} />
                    </td>
                  </tr>,
                ];
              })}
            </tbody>
          </table>
          {shown.length > LIMIT && <div className="p-3 text-xs text-muted-foreground">Showing the {LIMIT} latest of {shown.length}. Use the filters to narrow the list.</div>}
        </CardContent>
      </Card>
    </div>
  );
}
