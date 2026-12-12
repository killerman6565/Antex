import { useMemo } from "react";
import { useWho } from "@/lib/session";
import { usePermissions } from "@/lib/permissions";
import type { SafeUser } from "@/modules/om/shared/schema";

// Sign-in is handled by the platform (Clerk, or the fixed demo user in the demo build). This keeps the old useAuth() shape for Order Management code.
export function AuthProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

const noopLogin = (_u: SafeUser) => {};
const noopLogout = async () => {};

export function useAuth() {
  const who = useWho();
  const { isAdmin } = usePermissions();
  const email = who?.email;
  const name = who?.name;
  const signedIn = !!who;
  // The user object must keep the same identity between renders. SyncProvider lists it as a dependency of
  // syncNow, so a new object on every render restarted the sync on every render and refetched /api/orders
  // about 40 times a second (Task 0 in docs/HANDOVER.md).
  const user = useMemo(
    () =>
      signedIn
        ? ({
            id: 0,
            email,
            username: name || "User",
            role: isAdmin ? "admin" : "user",
            createdAt: new Date(0),
          } as unknown as SafeUser)
        : null,
    [signedIn, email, name, isAdmin],
  );
  return useMemo(
    () => ({ user, loading: false, login: noopLogin, logout: noopLogout }),
    [user],
  );
}
