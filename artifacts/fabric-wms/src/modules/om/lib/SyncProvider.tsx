import { omFetch } from "@/modules/om/lib/omFetch";
import { useState, useEffect, useCallback, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { SyncContext, type SyncStatus, type SyncOptions } from "./syncEngine";
import { db, isTempId } from "./offlineDb";
import { useConnectivity } from "./connectivity";
import { useAuth } from "@/modules/om/contexts/AuthContext";

const MAX_RETRIES = 5;
const ORDERS_KEY = ["/api/orders"];

async function apiFetch(url: string, init?: RequestInit) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await omFetch(url, { ...init, signal: ctrl.signal, credentials: "include" });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || `HTTP ${res.status}`);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function backoffMs(retryCount: number): number {
  const base = Math.pow(2, retryCount) * 1000;
  const jitter = Math.random() * 1000;
  return base + jitter;
}

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { isOnline } = useConnectivity();
  const queryClient = useQueryClient();
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("idle");
  const [pendingCount, setPendingCount] = useState(0);
  const [lastSyncAt, setLastSyncAt] = useState<Date | null>(null);
  const syncingRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncNowRef = useRef<(() => Promise<void>) | null>(null);

  const refreshPendingCount = useCallback(async () => {
    const count = await db.syncQueue
      .filter((item) => !item.failedPermanently)
      .count();
    setPendingCount(count);
  }, []);

  const scheduleRetryIfNeeded = useCallback(async () => {
    if (!navigator.onLine || !syncNowRef.current) return;
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);

    const now = Date.now();
    const pending = await db.syncQueue
      .filter(
        (item) =>
          !item.failedPermanently &&
          item.retryCount < MAX_RETRIES &&
          (item.nextAttemptAt ?? 0) > now,
      )
      .toArray();

    if (pending.length === 0) return;

    const earliest = Math.min(...pending.map((item) => item.nextAttemptAt ?? 0));
    const delay = Math.max(1000, earliest - now);
    retryTimerRef.current = setTimeout(() => {
      syncNowRef.current?.();
    }, delay);
  }, []);

  const syncNow = useCallback(async (opts?: SyncOptions) => {
    const forced = opts?.force ?? false;
    if (!user) return;
    if (syncingRef.current || !navigator.onLine) return;

    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    syncingRef.current = true;
    setSyncStatus("syncing");

    try {
      const now = Date.now();
      const items = await db.syncQueue
        .filter(
          (item) =>
            !item.failedPermanently &&
            item.retryCount < MAX_RETRIES &&
            (forced || (item.nextAttemptAt ?? 0) <= now),
        )
        .sortBy("createdAt");

      let hadError = false;

      for (const item of items) {
        try {
          if (item.operation === "create") {
            const order = await apiFetch("/api/orders", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(item.payload),
            });
            if (order) {
              const tempId = item.recordId;
              const realId = String(order.id);

              if (isTempId(tempId)) {
                await db.orders.delete(tempId);
                const relatedItems = await db.syncQueue
                  .where("recordId")
                  .equals(tempId)
                  .toArray();
                for (const related of relatedItems) {
                  if (related.id !== item.id) {
                    await db.syncQueue.update(related.id!, { recordId: realId });
                  }
                }
              }
              await db.orders.put(order);
            }
            await db.syncQueue.delete(item.id!);
          } else if (item.operation === "update") {
            const order = await apiFetch(`/api/orders/${item.recordId}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(item.payload),
            });
            if (order) await db.orders.put(order);
            await db.syncQueue.delete(item.id!);
          } else if (item.operation === "delete") {
            await apiFetch(`/api/orders/${item.recordId}`, { method: "DELETE" });
            await db.syncQueue.delete(item.id!);
          }
        } catch {
          hadError = true;
          const newRetryCount = item.retryCount + 1;
          await db.syncQueue.update(item.id!, {
            retryCount: newRetryCount,
            nextAttemptAt: Date.now() + backoffMs(newRetryCount),
            failedPermanently: newRetryCount >= MAX_RETRIES,
          });
        }
      }

      setSyncStatus(hadError ? "error" : "idle");
      setLastSyncAt(new Date());
      queryClient.invalidateQueries({ queryKey: ORDERS_KEY });
    } catch {
      setSyncStatus("error");
    } finally {
      syncingRef.current = false;
      await refreshPendingCount();
      await scheduleRetryIfNeeded();
    }
  }, [user, queryClient, refreshPendingCount, scheduleRetryIfNeeded]);

  useEffect(() => {
    syncNowRef.current = syncNow;
  }, [syncNow]);

  useEffect(() => {
    refreshPendingCount();
    const interval = setInterval(refreshPendingCount, 5000);
    return () => clearInterval(interval);
  }, [refreshPendingCount]);

  useEffect(() => {
    if (isOnline && user) syncNow();
    return () => {
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [isOnline, user, syncNow]);

  return (
    <SyncContext.Provider value={{ syncStatus, pendingCount, lastSyncAt, syncNow }}>
      {children}
    </SyncContext.Provider>
  );
}
