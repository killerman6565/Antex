import { useQuery } from "@tanstack/react-query";

const QUERY_KEY = ["/api/pricing/garment-types"];

// Read only. The central garment type list is added to and edited in Settings (the Garment types tab).
// Returns an empty list while loading or if the request fails, so callers can fall back to their own default.
export function useGarmentTypes() {
  const { data } = useQuery<string[]>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const r = await fetch("/api/pricing/garment-types");
      if (!r.ok) throw new Error("Failed to load garment types");
      const d = await r.json();
      return Array.isArray(d) ? d.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
    },
  });
  const garmentTypes: string[] = data ?? [];
  return { garmentTypes };
}
