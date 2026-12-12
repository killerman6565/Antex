import { useClerk, useUser } from "@clerk/react";
import { DEMO_MODE, DEMO_USER } from "@/lib/demo";

// The signed-in person for display: Clerk normally, a fixed demo user in the demo build.
// DEMO_MODE is fixed at build time, so only one branch of each hook ever runs.
type Who = { email: string; name: string } | null;
const demoWho: Who = { email: DEMO_USER.email, name: DEMO_USER.name };
const demoSignOut = async (_opts?: unknown) => {};

export function useWho(): Who {
  if (DEMO_MODE) return demoWho;
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { user } = useUser();
  return user ? { email: user.primaryEmailAddress?.emailAddress ?? "", name: user.username ?? user.fullName ?? "" } : null;
}

export function useSignOut(): (opts?: { redirectUrl?: string }) => Promise<unknown> {
  if (DEMO_MODE) return demoSignOut;
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useClerk().signOut;
}
