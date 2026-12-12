import { useQuery } from "@tanstack/react-query";

const DEFAULTS = ["Karoo Outfitters", "Savanna Sportswear", "Harbour Workwear"];
const QUERY_KEY = ["/api/settings/customers"];

// Read only. Customers are added and edited in Settings (the Customers tab).
export function useCustomers() {
  const { data: customers = DEFAULTS } = useQuery<string[]>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const r = await fetch("/api/settings/customers");
      if (!r.ok) throw new Error("Failed to load customers");
      const data = await r.json();
      return Array.isArray(data) && data.length ? data : DEFAULTS;
    },
  });

  return { customers };
}
