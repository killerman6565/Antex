import { useQuery } from "@tanstack/react-query";

// Fabric types are quality + colour names (e.g. "Lauren White") derived from the
// Fabric Catalogue in Settings. This hook is read-only; edit the catalogue instead.
const DEFAULTS = [
  "Kiki Black", "Lauren White", "Lauren Black", "Lauren Pink", "Lauren Blue",
  "Jay Jet Black", "Basil Black", "Jess Seafoam", "Scuba Black", "Swimwear Black",
  "Conti Navy", "Harbour SJ Royal Blue", "Harbour SJ Sky Blue",
];
const QUERY_KEY = ["/api/settings/fabric-types"];

export function useFabricTypes() {
  const { data: fabricTypes = DEFAULTS } = useQuery<string[]>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const r = await fetch("/api/settings/fabric-types");
      if (!r.ok) throw new Error("Failed to load fabric types");
      const data = await r.json();
      return Array.isArray(data) && data.length ? data : DEFAULTS;
    },
  });

  return { fabricTypes };
}
