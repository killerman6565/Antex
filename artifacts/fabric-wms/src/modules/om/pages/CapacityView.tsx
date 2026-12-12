import { omFetch } from "@/modules/om/lib/omFetch";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { addMonths, format, startOfMonth } from "date-fns";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { useConfig } from "@/modules/om/hooks/use-config";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Legend, CartesianGrid, ReferenceLine,
} from "recharts";

type Client = string;
const PALETTE = ["#006600", "#1b6a66", "#475569", "#d99306", "#94a3b8"];
const MONTHS_AHEAD = 6;
const SETTINGS_KEY = ["/api/factory-capacity"];

type Settings = { monthlyCapacity: number; allocations: Record<Client, number> };
const EMPTY: Settings = { monthlyCapacity: 0, allocations: {} };

function normalizeSettings(value: unknown, clients: string[]): Settings {
  const candidate = value && typeof value === "object" ? value as Partial<Settings> : {};
  const allocations = (candidate.allocations && typeof candidate.allocations === "object"
    ? candidate.allocations
    : {}) as Partial<Record<Client, number>>;
  const monthlyCapacity = Number(candidate.monthlyCapacity);

  return {
    monthlyCapacity: Number.isFinite(monthlyCapacity) ? monthlyCapacity : 0,
    allocations: Object.fromEntries(clients.map((c) => [c, Number((allocations as any)[c]) || 0])) as Record<Client, number>,
  };
}

async function api(url: string, init?: RequestInit) {
  const res = await omFetch(url, { credentials: "include", headers: { "Content-Type": "application/json" }, ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any).message || `HTTP ${res.status}`);
  return data;
}

const clientKey = (s: string) => (s || "").toLowerCase().replace(/[^a-z]/g, "");
const matchClient = (orderClient: string, clients: string[]): Client | null =>
  clients.find((c) => clientKey(orderClient).startsWith(clientKey(c))) || null;
const n0 = (v: number) => Math.round(v).toLocaleString();

export default function CapacityView() {
  const { data: orders = [], isLoading } = useOrders();
  const qc = useQueryClient();
  const { data: cfg } = useConfig();
  const CLIENTS = useMemo(() => {
    const set = new Set<string>(cfg ? cfg.customers.filter((c) => c.active).map((c) => c.name) : []);
    for (const o of orders as any[]) if (o.client) set.add(String(o.client));
    return Array.from(set);
  }, [cfg, orders]);
  const CLIENT_COLOURS: Record<string, string> = Object.fromEntries(CLIENTS.map((c, i) => [c, PALETTE[i % PALETTE.length]]));
  const { data: saved } = useQuery<Settings>({
    queryKey: SETTINGS_KEY,
    queryFn: async () => normalizeSettings(await api("/api/factory-capacity"), CLIENTS),
  });
  const [form, setForm] = useState<Settings>(EMPTY);
  useEffect(() => { if (saved) setForm(normalizeSettings(saved, CLIENTS)); }, [saved, CLIENTS.join("|")]);

  const save = useMutation({
    mutationFn: (s: Settings) => api("/api/factory-capacity", { method: "PUT", body: JSON.stringify(s) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: SETTINGS_KEY }),
  });

  const settings = normalizeSettings(saved || EMPTY, CLIENTS);
  const cap = settings.monthlyCapacity;
  const allocUnits = (c: Client) => (cap * (settings.allocations[c] || 0)) / 100;
  const allocatedPct = CLIENTS.reduce((s, c) => s + (settings.allocations[c] || 0), 0);
  const formPct = CLIENTS.reduce((s, c) => s + (Number(form.allocations[c]) || 0), 0);
  const formValid = form.monthlyCapacity >= 0 && formPct <= 100 && CLIENTS.every((c) => (form.allocations[c] || 0) >= 0);
  const dirty = JSON.stringify(form) !== JSON.stringify(settings);

  // Booked units per client per month (by required delivery date, excluding cancelled orders)
  const months = useMemo(() => {
    const start = startOfMonth(new Date());
    const list = Array.from({ length: MONTHS_AHEAD }, (_, i) => {
      const d = addMonths(start, i);
      return { key: format(d, "yyyy-MM"), label: format(d, "MMM yyyy"), booked: Object.fromEntries(CLIENTS.map((c) => [c, 0])) as Record<Client, number> };
    });
    const byKey = Object.fromEntries(list.map((m) => [m.key, m]));
    for (const o of orders as any[]) {
      if (o.status === "Cancelled" || !o.deliveryDate) continue;
      const c = matchClient(o.client, CLIENTS);
      const m = c && byKey[String(o.deliveryDate).slice(0, 7)];
      if (c && m) m.booked[c] += Number(o.orderedQuantity) || 0;
    }
    return list;
  }, [orders, CLIENTS]);

  const chartData = months.map((m) => ({ month: m.label.slice(0, 3), ...m.booked }));

  if (isLoading) return <div className="p-6 text-sm text-muted-foreground">Loading...</div>;

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Factory Capacity View</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Average monthly capacity and how it is allocated across clients, compared with orders booked for the next {MONTHS_AHEAD} months.
        </p>
      </div>

      {/* Summary tiles */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
        <Card className="">
          <CardHeader className="pb-2 px-4 pt-4"><CardTitle className="text-sm font-medium text-muted-foreground">Avg monthly capacity</CardTitle></CardHeader>
          <CardContent className="px-4 pb-4">
            <div className="text-3xl font-semibold font-display">{cap ? n0(cap) : "-"}</div>
            <p className="text-xs text-muted-foreground mt-1">units per month</p>
          </CardContent>
        </Card>
        {CLIENTS.map((c) => (
          <Card key={c} className="">
            <CardHeader className="pb-2 px-4 pt-4"><CardTitle className="text-sm font-medium text-muted-foreground">Allocated to {c}</CardTitle></CardHeader>
            <CardContent className="px-4 pb-4">
              <div className="text-3xl font-semibold font-display">{cap ? n0(allocUnits(c)) : "-"}</div>
              <p className="text-xs text-muted-foreground mt-1">{settings.allocations[c] || 0}% of capacity</p>
            </CardContent>
          </Card>
        ))}
        <Card className="">
          <CardHeader className="pb-2 px-4 pt-4"><CardTitle className="text-sm font-medium text-muted-foreground">Unallocated</CardTitle></CardHeader>
          <CardContent className="px-4 pb-4">
            <div className="text-3xl font-semibold font-display">{cap ? n0((cap * (100 - allocatedPct)) / 100) : "-"}</div>
            <p className="text-xs text-muted-foreground mt-1">{100 - allocatedPct}% of capacity</p>
          </CardContent>
        </Card>
      </div>


      {/* Booked vs allocated by month */}
      <Card>
        <CardHeader>
          <CardTitle className="font-display">Booked vs allocated, by month</CardTitle>
          <p className="text-xs text-muted-foreground">Booked = ordered units of each client's orders due that month (by required delivery date), excluding cancelled orders.</p>
        </CardHeader>
        <CardContent className="space-y-6">
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={chartData} margin={{ top: 20, right: 8, left: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="month" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 12 }} axisLine={false} tickLine={false} width={60} tickFormatter={(v: any) => Number(v).toLocaleString()} />
              <Tooltip formatter={(v: any) => Number(v).toLocaleString()} />
              <Legend />
              {CLIENTS.map((c) => <Bar key={c} dataKey={c} stackId="a" fill={CLIENT_COLOURS[c]} name={`${c} booked`} />)}
              {cap > 0 && <ReferenceLine y={cap} stroke="#dc2626" strokeDasharray="4 4" label={{ value: "Capacity", position: "insideTopRight", fontSize: 11, fill: "#dc2626" }} />}
            </BarChart>
          </ResponsiveContainer>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground border-b">
                  <th className="py-2 pr-3">Month</th>
                  {CLIENTS.map((c) => <th key={c} className="py-2 pr-3 text-right">{c}: booked / allocated</th>)}
                  <th className="py-2 pr-3 text-right">Total booked / capacity</th>
                </tr>
              </thead>
              <tbody>
                {months.map((m) => {
                  const total = CLIENTS.reduce((s, c) => s + m.booked[c], 0);
                  return (
                    <tr key={m.key} className="border-b last:border-0">
                      <td className="py-2 pr-3 font-medium">{m.label}</td>
                      {CLIENTS.map((c) => {
                        const a = allocUnits(c);
                        const over = a > 0 && m.booked[c] > a;
                        return (
                          <td key={c} className={`py-2 pr-3 text-right whitespace-nowrap ${over ? "text-red-600 font-semibold" : ""}`}>
                            {n0(m.booked[c])} / {cap ? n0(a) : "-"}
                            {a > 0 && <span className="ml-1 text-xs text-muted-foreground">({Math.round((m.booked[c] / a) * 100)}%)</span>}
                          </td>
                        );
                      })}
                      <td className={`py-2 pr-3 text-right whitespace-nowrap font-semibold ${cap > 0 && total > cap ? "text-red-600" : ""}`}>
                        {n0(total)} / {cap ? n0(cap) : "-"}
                        {cap > 0 && <span className="ml-1 text-xs text-muted-foreground font-normal">({Math.round((total / cap) * 100)}%)</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">Red = booked units exceed that client's allocation (or total capacity) for the month.</p>
        </CardContent>
      </Card>

      {/* Capacity settings: set once, so they sit under the chart and stay folded until needed */}
      <details className="rounded-lg border bg-card">
        <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Capacity settings: average monthly capacity and allocation</summary>
        <div className="px-2 pb-2">
      
      <Card>
        <CardHeader><CardTitle className="font-display">Capacity settings</CardTitle></CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-4 items-end">
            <label className="text-sm font-medium">
              Avg monthly capacity (units)
              <input type="number" min={0} className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={form.monthlyCapacity || ""} data-testid="input-monthly-capacity"
                onChange={(e) => setForm({ ...form, monthlyCapacity: Number(e.target.value) || 0 })} />
            </label>
            {CLIENTS.map((c) => (
              <label key={c} className="text-sm font-medium">
                {c} allocation (%)
                <input type="number" min={0} max={100} className="mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={form.allocations[c] || ""} data-testid={`input-alloc-${c}`}
                  onChange={(e) => setForm({ ...form, allocations: { ...form.allocations, [c]: Number(e.target.value) || 0 } })} />
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-4 mt-4">
            <Button onClick={() => save.mutate(form)} disabled={!formValid || !dirty || save.isPending} data-testid="button-save-capacity">
              {save.isPending ? "Saving..." : "Save"}
            </Button>
            <span className={`text-sm ${formPct > 100 ? "text-red-600 font-semibold" : "text-muted-foreground"}`}>
              Total allocated: {formPct}%{formPct > 100 ? " (cannot exceed 100%)" : ""}
            </span>
            {save.isError && <span className="text-sm text-red-600">Could not save: {(save.error as Error).message}</span>}
          </div>
        </CardContent>
      </Card>
        </div>
      </details>
    </div>
  );
}
