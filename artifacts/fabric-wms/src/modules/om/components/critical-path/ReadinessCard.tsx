import { omFetch } from "@/modules/om/lib/omFetch";
import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { StoresSuggestion } from "@/modules/om/components/critical-path/StoresSuggestion";

type Status = "ready" | "not_ready" | "not_required";
type Item = { orderId: string; item: string; status: Status };
type Override = { orderId: string; by: string; reason: string; at: string };
type Data = { items: Item[]; overrides: Override[] };
const KEY = ["/api/cp-readiness"];

async function call(method: string, url: string, body?: unknown) {
  const r = await omFetch(url, { method, credentials: "include", headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as any).message || "Request failed");
  return d;
}

export function useReadiness(orderId: string, list: string[]) {
  // Only this order's answers are asked for. KEY is the front of this key, so saving here still refreshes it.
  const { data } = useQuery<Data>({ queryKey: [...KEY, orderId], enabled: !!orderId, queryFn: () => call("GET", "/api/cp-readiness?orderIds=" + encodeURIComponent(orderId)) });
  return useMemo(() => {
    const map = new Map<string, Status>();
    for (const i of data?.items || []) if (i.orderId === orderId) map.set(i.item, i.status);
    const open = list.filter((i) => map.get(i) !== "ready" && map.get(i) !== "not_required");
    const override = (data?.overrides || []).find((o) => o.orderId === orderId) || null;
    return { map, open, ready: open.length === 0, override };
  }, [data, orderId, list]);
}

const OPTIONS: { v: Status; label: string; on: string }[] = [
  { v: "ready", label: "Ready", on: "bg-green-700 text-white border-green-700" },
  { v: "not_ready", label: "Not ready", on: "bg-red-700 text-white border-red-700" },
  { v: "not_required", label: "Not required", on: "bg-amber-500 text-white border-amber-500" },
];

export function ReadinessCard({ orderId, orderNo, items, sealOff }: { orderId: string; orderNo?: string; items: string[]; sealOff?: boolean }) {
  const rd = useReadiness(orderId, items);
  const qc = useQueryClient();
  const { toast } = useToast();
  const done = () => qc.invalidateQueries({ queryKey: KEY });
  const fail = (e: Error) => toast({ title: "Could not save", description: e.message, variant: "destructive" });
  const setItem = useMutation({
    mutationFn: (v: { item: string; status: Status | null }) => call("PUT", "/api/cp-readiness/" + encodeURIComponent(orderId), v),
    onSuccess: done, onError: fail,
  });
  const allReady = useMutation({
    mutationFn: () => call("PUT", "/api/cp-readiness/" + encodeURIComponent(orderId) + "/all", { status: "ready" }),
    onSuccess: done, onError: fail,
  });
  const override = useMutation({
    mutationFn: (reason: string) => call("PUT", "/api/cp-readiness/" + encodeURIComponent(orderId) + "/override", { reason }),
    onSuccess: done, onError: fail,
  });
  const clearOverride = useMutation({
    mutationFn: () => call("DELETE", "/api/cp-readiness/" + encodeURIComponent(orderId) + "/override"),
    onSuccess: done, onError: fail,
  });
  if (!items.length) return null;
  const readyCount = items.length - rd.open.length;
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="font-display text-base">Production readiness check</CardTitle>
          <div className="flex items-center gap-3 text-sm">
            <span className={"rounded px-2 py-0.5 text-xs font-semibold " + (rd.ready ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800")}>
              {rd.ready ? "Ready for production" : rd.open.length + " open of " + items.length}
            </span>
            <span className="text-xs text-muted-foreground">{readyCount} of {items.length} ready or not required</span>
            <button className="rounded border px-2 py-1 text-xs hover:bg-muted" onClick={() => allReady.mutate()}>Mark all ready</button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Every item must be Ready or Not required before the gated step (cutting) can be recorded. Choose the same button again to clear it.{sealOff ? " Seal items are left out because this order is marked seal not required." : ""}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-x-8 gap-y-2 md:grid-cols-2">
          {items.map((it) => {
            const cur = rd.map.get(it);
            return (
              <div key={it} className="flex items-center justify-between gap-3 border-b py-1.5 text-sm">
                <div className="min-w-0">
                  <span className={cur ? "" : "text-muted-foreground"}>{it}</span>
                  {orderNo && /^material$/i.test(it.trim()) && cur !== "ready" && (
                    <StoresSuggestion className="mt-1" orderNo={orderNo} kind="material" onUse={() => setItem.mutate({ item: it, status: "ready" })} />
                  )}
                </div>
                <div className="flex gap-1">
                  {OPTIONS.map((o) => (
                    <button
                      key={o.v}
                      className={"rounded border px-2 py-1 text-xs " + (cur === o.v ? o.on : "text-muted-foreground hover:bg-muted")}
                      onClick={() => setItem.mutate({ item: it, status: cur === o.v ? null : o.v })}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        {!rd.ready && (
          <div className="text-sm">
            {rd.override ? (
              <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">
                Manager override by {rd.override.by} on {format(parseISO(rd.override.at), "dd/MM/yyyy")}: {rd.override.reason}{" "}
                <button className="ml-2 underline" onClick={() => clearOverride.mutate()}>Remove override</button>
              </div>
            ) : (
              <button
                className="rounded border px-3 py-1.5 text-xs hover:bg-muted"
                onClick={() => {
                  const reason = window.prompt("Reason for proceeding without a complete readiness check?");
                  if (reason && reason.trim().length >= 3) override.mutate(reason.trim());
                }}
              >
                Override and allow cutting to proceed
              </button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
