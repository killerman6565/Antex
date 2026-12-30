import { usePerms } from "@/lib/permissions";

// Who is shown prices and costs. The server never sends them to anyone else (api ax/money.ts); this only keeps empty money boxes off the screen.
export function useMoney() {
  const { can, loading } = usePerms();
  return { money: can("ax.money"), loading };
}
