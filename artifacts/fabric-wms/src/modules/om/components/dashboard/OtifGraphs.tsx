import { useMemo } from "react";
import { format, parseISO } from "date-fns";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { useConfig } from "@/modules/om/hooks/use-config";

const RED = "hsl(var(--primary))";
const TEAL = "#1b6a66";
const SLATE = "#475569";
const AMBER = "#d99306";
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : null);

type Row = { client: string; month: string; ordered: number; sent: number; onTime: boolean; inFull: boolean };

export function OtifGraphs() {
  const { data: orders = [] } = useOrders();
  const { data: cfg } = useConfig();
  const tol = cfg?.settings.inFullTolerancePct ?? 0;

  const rows: Row[] = useMemo(
    () =>
      (orders as any[])
        .filter((o) => o.status === "Dispatched" && o.deliveryDate && o.dispatchedDate && !o.noDeliveryDate)
        .map((o) => {
          const ordered = Number(o.orderedQuantity) || 0;
          const sent = Number(o.dispatchedQuantity) || 0;
          return {
            client: String(o.client),
            // The date the customer holds us to: our own date moves do not count (see otifDate on the order).
            month: String(o.otifDate || o.deliveryDate).slice(0, 7),
            ordered,
            sent,
            onTime: String(o.dispatchedDate) <= String(o.otifDate || o.deliveryDate),
            inFull: sent >= ordered * (1 - tol / 100),
          };
        }),
    [orders, tol],
  );

  const monthly = useMemo(() => {
    const m: Record<string, { n: number; ot: number; inf: number; both: number; ordered: number; sent: number }> = {};
    for (const r of rows) {
      const x = (m[r.month] ||= { n: 0, ot: 0, inf: 0, both: 0, ordered: 0, sent: 0 });
      x.n++;
      if (r.onTime) x.ot++;
      if (r.inFull) x.inf++;
      if (r.onTime && r.inFull) x.both++;
      x.ordered += r.ordered;
      x.sent += r.sent;
    }
    return Object.keys(m)
      .sort()
      .slice(-12)
      .map((k) => ({
        label: format(parseISO(k + "-01"), "MMM yy"),
        otif: pct(m[k].both, m[k].n),
        onTime: pct(m[k].ot, m[k].n),
        inFull: pct(m[k].inf, m[k].n),
        ordered: m[k].ordered,
        sent: m[k].sent,
        orders: m[k].n,
      }));
  }, [rows]);

  const byClient = useMemo(() => {
    const m: Record<string, { n: number; both: number }> = {};
    for (const r of rows) {
      const x = (m[r.client] ||= { n: 0, both: 0 });
      x.n++;
      if (r.onTime && r.inFull) x.both++;
    }
    return Object.entries(m)
      .map(([client, x]) => ({ client, otif: pct(x.both, x.n), orders: x.n }))
      .sort((a, b) => b.orders - a.orders);
  }, [rows]);

  const box = "h-60";
  const axis = { fontSize: 11 };
  return (
    <div>
      <h3 className="text-xs text-muted-foreground font-semibold mb-1">OTIF performance</h3>
      <p className="text-xs text-muted-foreground mb-3">
        Dispatched orders by customer delivery month. On time means dispatched on or before the delivery date. In full means at least{" "}
        {tol > 0 ? 100 - tol + "% of " : ""}the ordered quantity.
      </p>
      {rows.length === 0 ? (
        <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">No dispatched orders with a delivery date yet.</CardContent></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-3">
          <Card className="md:col-span-2">
            <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">OTIF, on time and in full by month (%)</CardTitle></CardHeader>
            <CardContent className={box}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={monthly} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="label" tick={axis} />
                  <YAxis domain={[0, 100]} tick={axis} />
                  <Tooltip />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Line type="linear" dataKey="onTime" name="On time" stroke={TEAL} strokeWidth={2} dot connectNulls />
                  <Line type="linear" dataKey="inFull" name="In full" stroke={SLATE} strokeWidth={2} dot connectNulls />
                  <Line type="linear" dataKey="otif" name="OTIF" stroke={RED} strokeWidth={2.5} dot connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">OTIF by client (%)</CardTitle></CardHeader>
            <CardContent className={box}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byClient} layout="vertical" margin={{ top: 8, right: 16, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis type="number" domain={[0, 100]} tick={axis} />
                  <YAxis type="category" dataKey="client" width={110} tick={axis} />
                  <Tooltip />
                  <Bar dataKey="otif" name="OTIF %" fill={RED} radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
          <Card className="md:col-span-3">
            <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Units ordered against units dispatched by month</CardTitle></CardHeader>
            <CardContent className={box}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthly} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="label" tick={axis} />
                  <YAxis tick={axis} />
                  <Tooltip />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="ordered" name="Ordered" fill={SLATE} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="sent" name="Dispatched" fill={AMBER} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
