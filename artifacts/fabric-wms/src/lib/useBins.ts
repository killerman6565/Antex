import { useQuery } from "@tanstack/react-query";

export type BinLayout = { rows: string[]; racks: number; levels: number; capacity: number };
export type BinInfo = { name: string; row: string; rack: number; level: number; rolls: number; metres: number; capacity: number; pct: number };
export type BinsData = {
  layout: BinLayout;
  bins: BinInfo[];
  virtual: { name: string; rolls: number; metres: number }[];
  unassigned: { rolls: number; metres: number; locations: string[] };
  totals: { bins: number; capacity: number; rolls: number; pct: number; overBins: number; fullBins: number };
  incoming: { rolls: number; deliveries: number };
  projected: { rolls: number; pct: number; overBy: number };
};

export const BINS_QUERY_KEY = ["/api/bins"];

// Valid storage locations: the generated bins (e.g. A-3-2) plus the virtual Receiving and Cutting areas.
export function useBins() {
  const { data, isLoading } = useQuery<BinsData>({
    queryKey: BINS_QUERY_KEY,
    queryFn: async () => {
      const r = await fetch("/api/bins");
      if (!r.ok) throw new Error("Failed to load bins");
      return r.json();
    },
    staleTime: 15_000,
  });
  const binNames: string[] = data ? [...data.bins.map((b) => b.name), ...data.virtual.map((v) => v.name)] : [];
  return { data, binNames, isLoading };
}
