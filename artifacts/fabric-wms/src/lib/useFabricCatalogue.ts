import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

// A fabric QUALITY (e.g. Lauren) has one or more COLOURS. The fabric name used
// across the app is "<quality> <colour>", e.g. "Lauren White".
export type FabricColour = { colour: string; code: string; archived?: boolean };
export type FabricQuality = {
  id: string;
  quality: string;
  code: string;
  cat: string;
  customer: string;
  composition: string;
  supplier: string;
  archived?: boolean;
  colours: FabricColour[];
};

const QUERY_KEY = ["/api/settings/fabric-catalogue"];

export function typeName(q: FabricQuality, c: FabricColour): string {
  return (q.quality + " " + c.colour).trim();
}

// Find the quality a flat fabric type name belongs to (e.g. "Lauren White" -> Lauren).
export function qualityOfType(catalogue: FabricQuality[], type: string): FabricQuality | null {
  const n = String(type || "").trim().toLowerCase();
  for (const q of catalogue) {
    for (const c of q.colours || []) {
      if (typeName(q, c).toLowerCase() === n) return q;
    }
  }
  return null;
}

export function useFabricCatalogue() {
  const queryClient = useQueryClient();

  const { data: catalogue = [], isLoading } = useQuery<FabricQuality[]>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const r = await fetch("/api/settings/fabric-catalogue");
      if (!r.ok) throw new Error("Failed to load fabric catalogue");
      const d = await r.json();
      return Array.isArray(d) ? d : [];
    },
  });

  const mutation = useMutation({
    mutationFn: async (next: FabricQuality[]) => {
      const r = await fetch("/api/settings/fabric-catalogue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!r.ok) throw new Error("Failed to save fabric catalogue");
      return (await r.json()) as FabricQuality[];
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(QUERY_KEY, saved);
      queryClient.invalidateQueries({ queryKey: ["/api/settings/fabric-types"] });
    },
  });

  return {
    catalogue,
    isLoading,
    save: (next: FabricQuality[]) => mutation.mutate(next),
    saving: mutation.isPending,
    error: mutation.error,
  };
}
