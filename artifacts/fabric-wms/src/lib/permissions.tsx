import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useGetPermissions, getGetPermissionsQueryKey } from "@workspace/api-client-react";

const PermissionContext = createContext({ isAdmin: false, checking: true, failed: false, refresh: () => {} });
export function PermissionsProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const query = useGetPermissions({
    query: { queryKey: getGetPermissionsQueryKey(), staleTime: 0, retry: false, refetchOnWindowFocus: "always", refetchOnMount: "always", refetchInterval: 180_000 },
  });
  const lastRole = useRef<string | undefined>(undefined);
  const state = query.isError ? "denied" : query.data ? `${query.data.userId}:${query.data.isAdmin}` : undefined;
  useEffect(() => {
    if (state !== undefined && lastRole.current !== undefined && state !== lastRole.current) {
      // Cancel in-flight responses before removing the old identity's private data.
      const filter = { predicate: (q: { queryKey: readonly unknown[] }) => q.queryKey[0] !== getGetPermissionsQueryKey()[0] };
      void client.cancelQueries(filter).then(() => client.removeQueries(filter));
    }
    if (state !== undefined) lastRole.current = state;
  }, [client, state]);
  useEffect(() => {
    const denied = () => { void query.refetch(); };
    window.addEventListener("argento:access-denied", denied);
    return () => window.removeEventListener("argento:access-denied", denied);
  }, [query.refetch]);
  // Keep a confirmed admin screen mounted during background refresh so a password
  // handoff isn't lost. Initial load and any failed/revoked permission fail closed.
  const checking = query.isPending;
  return <PermissionContext.Provider value={{
    isAdmin: !query.isError && !checking && query.data?.isAdmin === true,
    checking, failed: query.isError, refresh: () => { void query.refetch(); },
  }}>{children}</PermissionContext.Provider>;
}
export function usePermissions() { return useContext(PermissionContext); }
export function AdminOnly({ children }: { children: ReactNode }) {
  const { isAdmin, checking, failed, refresh } = usePermissions();
  if (checking) return <p className="p-6 text-sm text-muted-foreground">Checking administrator access…</p>;
  if (!isAdmin) return <section className="rounded-xl border bg-white p-6 space-y-3" role="alert">
    <h1 className="text-xl font-semibold">Access denied</h1>
    <p>{failed ? "Unable to confirm your permissions. No protected content has been loaded." : "This section is only available to administrators with an email address."}</p>
    <button className="text-red-800 underline" onClick={refresh}>Check access again</button>
  </section>;
  return <>{children}</>;
}

// What this person may do beyond the administrator check above: the roles an administrator has given them (see the People and Settings pages).
// An administrator may do everything. In the demo everyone is an administrator.
//   const { can } = usePerms();   can("po.approve")   or   <Can perm="invoice.issue">...</Can>
type PermInfo = { roles: string[]; perms: string[]; stationId: string };
export function usePerms() {
  const { isAdmin } = usePermissions();
  // the same request the administrator check already makes: one call, read two ways
  const read = useGetPermissions({ query: { queryKey: getGetPermissionsQueryKey(), staleTime: 60_000, retry: false } });
  const raw = read.data as unknown as Partial<PermInfo> | undefined;
  const q = { data: raw ? { roles: raw.roles || [], perms: raw.perms || [], stationId: raw.stationId || "" } : undefined, isPending: read.isPending };
  const perms = q.data?.perms || [];
  const can = (perm: string) => isAdmin || perms.includes("*") || perms.includes(perm) || perms.includes(perm.split(".")[0] + ".*");
  return { roles: q.data?.roles || [], perms, stationId: q.data?.stationId || "", can, loading: q.isPending };
}
export function Can({ perm, children, fallback = null }: { perm: string; children: ReactNode; fallback?: ReactNode }) {
  const { can, loading } = usePerms();
  if (loading) return null;
  return <>{can(perm) ? children : fallback}</>;
}
