import { createContext, useContext } from "react";

export type SyncStatus = "idle" | "syncing" | "error";

export interface SyncOptions {
  force?: boolean;
}

export interface SyncContextValue {
  syncStatus: SyncStatus;
  pendingCount: number;
  lastSyncAt: Date | null;
  syncNow: (opts?: SyncOptions) => Promise<void>;
}

export const SyncContext = createContext<SyncContextValue>({
  syncStatus: "idle",
  pendingCount: 0,
  lastSyncAt: null,
  syncNow: async () => {},
});

export function useSyncEngine() {
  return useContext(SyncContext);
}
