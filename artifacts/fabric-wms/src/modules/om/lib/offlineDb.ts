import Dexie, { type Table } from "dexie";
import type { Order } from "@/modules/om/shared/schema";

export interface SyncQueueItem {
  id?: number;
  operation: "create" | "update" | "delete";
  recordId: string;
  payload: Partial<Order>;
  retryCount: number;
  nextAttemptAt: number;
  createdAt: number;
  failedPermanently?: boolean;
}

class OfflineDB extends Dexie {
  orders!: Table<Order, string>;
  syncQueue!: Table<SyncQueueItem, number>;

  constructor() {
    super("nkosi-offline-db");
    this.version(1).stores({
      orders: "id, client, status, deliveryDate, garmentType",
      syncQueue: "++id, operation, recordId, retryCount, createdAt",
    });
    this.version(2).stores({
      orders: "id, client, status, deliveryDate, garmentType",
      syncQueue: "++id, operation, recordId, retryCount, createdAt, nextAttemptAt",
    });
  }
}

export const db = new OfflineDB();

export function makeTempId(): string {
  return `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function isTempId(id: string): boolean {
  return id.startsWith("tmp_");
}
