import { omFetch } from "@/modules/om/lib/omFetch";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { db, makeTempId } from "@/modules/om/lib/offlineDb";
import { queryClient as moduleQueryClient } from "@/modules/om/lib/queryClient";
import { getIsOnline } from "@/modules/om/lib/connectivity";
import type { Order } from "@/modules/om/shared/schema";

export const ORDERS_KEY = ["/api/orders"];

/** An HTTP answer from the server that is not a success. `status` lets callers tell a refusal from a network failure. */
class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** The server looked at the order and refused it (bad input 400, clash 409). Retrying later cannot help, so the change must not be queued. */
function isRefused(e: unknown): boolean {
  return e instanceof HttpError && (e.status === 400 || e.status === 409 || e.status === 422);
}

async function apiFetch(url: string, init?: RequestInit) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await omFetch(url, {
      ...init,
      signal: ctrl.signal,
      credentials: "include",
    });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new HttpError(data.message || `HTTP ${res.status}`, res.status);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function refreshOrdersFromServer(): Promise<void> {
  try {
    const fresh: Order[] = await apiFetch("/api/orders");
    const pending = await db.syncQueue.toArray();
    const pendingRecordIds = new Set(pending.map((item) => item.recordId));

    const freshIds = new Set(fresh.map((o) => String(o.id)));

    const safeFresh = fresh.filter((o) => !pendingRecordIds.has(String(o.id)));
    if (safeFresh.length > 0) {
      await db.orders.bulkPut(safeFresh);
    }

    const localOrders = await db.orders.toArray();
    const ghostIds = localOrders
      .map((o) => o.id)
      .filter((id) => !freshIds.has(String(id)) && !pendingRecordIds.has(id));
    if (ghostIds.length > 0) {
      await db.orders.bulkDelete(ghostIds);
    }

    const all = await db.orders.toArray();
    moduleQueryClient.setQueryData<Order[]>(ORDERS_KEY, all);
  } catch {
    // Stay with IndexedDB data
  }
}

export function useOrders() {
  return useQuery<Order[]>({
    queryKey: ORDERS_KEY,
    queryFn: async () => {
      const cached = await db.orders.toArray();

      if (cached.length > 0) {
        if (getIsOnline()) {
          refreshOrdersFromServer();
        }
        return cached;
      }

      if (getIsOnline()) {
        try {
          const fresh: Order[] = await apiFetch("/api/orders");
          await db.orders.bulkPut(fresh);
          return fresh;
        } catch {
          return [];
        }
      }

      return [];
    },
    staleTime: 30_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    // Orders deleted or changed on another device show up here within a minute, without a manual refresh.
    refetchInterval: 60_000,
    retry: false,
  });
}

export function useOrder(id: string) {
  return useQuery<Order>({
    queryKey: ["/api/orders", id],
    queryFn: async () => {
      const cached = await db.orders.get(id);
      if (cached) {
        if (getIsOnline()) {
          apiFetch(`/api/orders/${id}`)
            .then(async (fresh) => {
              if (fresh) {
                await db.orders.put(fresh);
                moduleQueryClient.setQueryData(["/api/orders", id], fresh);
              }
            })
            .catch(() => {});
        }
        return cached;
      }
      if (getIsOnline()) {
        const order = await apiFetch(`/api/orders/${id}`);
        if (order) await db.orders.put(order);
        return order;
      }
      throw new Error("Order not found offline");
    },
    enabled: !!id,
    retry: false,
  });
}

function makeQueueItem(
  operation: "create" | "update" | "delete",
  recordId: string,
  payload: Partial<Order>,
) {
  return {
    operation,
    recordId,
    payload,
    retryCount: 0,
    nextAttemptAt: 0,
    createdAt: Date.now(),
  };
}

export function useCreateOrder() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (data: any) => {
      const tempId = makeTempId();
      const balance = (data.orderedQuantity || 0) - (data.dispatchedQuantity || 0);
      const localOrder: Order = {
        id: tempId,
        client: data.client || "",
        deliveryDate: data.deliveryDate || "",
        orderNo: data.orderNo || "",
        styleName: data.styleName || "",
        description: data.description || "",
        colour: data.colour || "",
        orderedQuantity: data.orderedQuantity || 0,
        materialDeliveryDate: data.materialDeliveryDate || "",
        cutQuantity: data.cutQuantity || 0,
        dispatchedQuantity: data.dispatchedQuantity || 0,
        balance,
        variances: data.variances || 0,
        garmentType: data.garmentType || "Other",
        orderType: data.orderType || "CMT",
        status: data.status || "On-Line",
        comments: data.comments ?? null,
        dispatchedDate: data.dispatchedDate ?? null,
        isOnTimeFull: false,
        lateReason: data.lateReason ?? null,
        noDeliveryDate: data.noDeliveryDate ?? false,
        trimsOnTime: data.trimsOnTime ?? null,
        productionStartDate: data.productionStartDate ?? null,
        productionEndDate: data.productionEndDate ?? null,
      };

      await db.orders.put(localOrder);
      queryClient.setQueryData<Order[]>(ORDERS_KEY, (prev) => [
        ...(prev ?? []),
        localOrder,
      ]);

      if (getIsOnline()) {
        try {
          const order: Order = await apiFetch("/api/orders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          });
          await db.orders.delete(tempId);
          await db.orders.put(order);
          queryClient.setQueryData<Order[]>(ORDERS_KEY, (prev) =>
            (prev ?? []).map((o) => (o.id === tempId ? order : o)),
          );
          return order;
        } catch (e) {
          if (isRefused(e)) {
            // The server said no (for example a negative quantity): take the local copy back out and show its message.
            await db.orders.delete(tempId);
            queryClient.setQueryData<Order[]>(ORDERS_KEY, (prev) => (prev ?? []).filter((o) => o.id !== tempId));
            throw e;
          }
          await db.syncQueue.add(makeQueueItem("create", tempId, data));
          return localOrder;
        }
      } else {
        await db.syncQueue.add(makeQueueItem("create", tempId, data));
        return localOrder;
      }
    },
    onSuccess: (_order: Order) => {
      toast({
        title: "Order saved",
        description: getIsOnline()
          ? "Order created successfully."
          : "Saved locally — will sync when online.",
      });
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });
}

export function useUpdateOrder() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: any }) => {
      const current = await db.orders.get(id);
      if (current) {
        const updated = { ...current, ...data };
        await db.orders.put(updated);
        queryClient.setQueryData<Order[]>(ORDERS_KEY, (prev) =>
          (prev ?? []).map((o) => (o.id === id ? updated : o)),
        );
      }

      if (getIsOnline()) {
        try {
          const order: Order = await apiFetch(`/api/orders/${id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          });
          await db.orders.put(order);
          queryClient.setQueryData<Order[]>(ORDERS_KEY, (prev) =>
            (prev ?? []).map((o) => (o.id === id ? order : o)),
          );
          return order;
        } catch (e) {
          if (isRefused(e)) {
            // The server said no: put the order back as it was and show its message.
            if (current) {
              await db.orders.put(current);
              queryClient.setQueryData<Order[]>(ORDERS_KEY, (prev) => (prev ?? []).map((o) => (o.id === id ? current : o)));
            }
            throw e;
          }
          await db.syncQueue.add(makeQueueItem("update", id, data));
          return current;
        }
      } else {
        await db.syncQueue.add(makeQueueItem("update", id, data));
        return current;
      }
    },
    onSuccess: () => {
      toast({
        title: "Order updated",
        description: getIsOnline()
          ? "Order updated successfully."
          : "Saved locally — will sync when online.",
      });
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });
}

export function useDeleteOrder() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (id: string) => {
      await db.orders.delete(id);
      queryClient.setQueryData<Order[]>(ORDERS_KEY, (prev) =>
        (prev ?? []).filter((o) => o.id !== id),
      );

      if (getIsOnline()) {
        try {
          await apiFetch(`/api/orders/${id}`, { method: "DELETE" });
        } catch {
          await db.syncQueue.add(makeQueueItem("delete", id, {}));
        }
      } else {
        await db.syncQueue.add(makeQueueItem("delete", id, {}));
      }
    },
    onSuccess: () => {
      toast({
        title: "Order deleted",
        description: getIsOnline()
          ? "Order deleted successfully."
          : "Removed locally — will sync when online.",
      });
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });
}

// Deletes several orders in one go with one confirmation toast. Each delete follows the same offline-safe path
// as a single delete: removed locally first, then on the server, or queued if the server cannot be reached.
export function useBulkDeleteOrders() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async (ids: string[]) => {
      const gone = new Set(ids);
      await db.orders.bulkDelete(ids);
      queryClient.setQueryData<Order[]>(ORDERS_KEY, (prev) => (prev ?? []).filter((o) => !gone.has(o.id)));
      let queued = 0;
      for (const id of ids) {
        if (getIsOnline()) {
          try {
            await apiFetch(`/api/orders/${id}`, { method: "DELETE" });
            continue;
          } catch {
            /* falls through to the queue */
          }
        }
        await db.syncQueue.add(makeQueueItem("delete", id, {}));
        queued++;
      }
      return { count: ids.length, queued };
    },
    onSuccess: ({ count, queued }) => {
      toast({
        title: count + (count === 1 ? " order deleted" : " orders deleted"),
        description: queued > 0 ? queued + " will finish syncing when online." : "Deleted successfully.",
      });
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });
}

export function useBulkUpdateStatus() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async ({ ids, status }: { ids: string[]; status: string }) => {
      const before = await db.orders.where("id").anyOf(ids).toArray();
      await db.orders.where("id").anyOf(ids).modify({ status });
      queryClient.setQueryData<Order[]>(ORDERS_KEY, (prev) =>
        (prev ?? []).map((o) => (ids.includes(o.id) ? { ...o, status } : o)),
      );

      if (getIsOnline()) {
        try {
          await apiFetch("/api/orders/bulk-status", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids, status }),
          });
        } catch (e) {
          if (isRefused(e)) {
            // The server said no: put every order back as it was and show its message.
            if (before.length > 0) await db.orders.bulkPut(before);
            const was = new Map(before.map((o) => [String(o.id), o]));
            queryClient.setQueryData<Order[]>(ORDERS_KEY, (prev) => (prev ?? []).map((o) => was.get(String(o.id)) ?? o));
            throw e;
          }
          for (const id of ids) {
            await db.syncQueue.add(makeQueueItem("update", id, { status } as any));
          }
        }
      } else {
        for (const id of ids) {
          await db.syncQueue.add(makeQueueItem("update", id, { status } as any));
        }
      }
    },
    onSuccess: () => {
      toast({
        title: "Orders updated",
        description: getIsOnline()
          ? "Orders updated successfully."
          : "Saved locally — will sync when online.",
      });
    },
    onError: (err: any) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });
}
