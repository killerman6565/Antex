import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

export type ThresholdMap = Record<string, number>;

const QUERY_KEY = ["/api/settings/thresholds"];

export function useMinThresholds() {
  const queryClient = useQueryClient();

  const { data: thresholds = {} } = useQuery<ThresholdMap>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const r = await fetch("/api/settings/thresholds");
      if (!r.ok) throw new Error("Failed to load thresholds");
      return r.json();
    },
    staleTime: 5 * 60_000,
    retry: 1,
    refetchOnWindowFocus: false,
  });

  const mutation = useMutation({
    mutationFn: async (map: ThresholdMap) => {
      const r = await fetch("/api/settings/thresholds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(map),
      });
      if (!r.ok) throw new Error("Failed to save thresholds");
      return r.json();
    },
    onSuccess: (_data, variables) => {
      queryClient.setQueryData(QUERY_KEY, variables);
    },
  });

  const saveAll = (map: ThresholdMap) => {
    const cleaned: ThresholdMap = {};
    for (const [k, v] of Object.entries(map)) {
      if (v > 0) cleaned[k] = v;
    }
    mutation.mutate(cleaned);
  };

  const setThreshold = (fabricType: string, metres: number | null) => {
    const next = { ...thresholds };
    if (metres === null || metres <= 0) {
      delete next[fabricType];
    } else {
      next[fabricType] = metres;
    }
    mutation.mutate(next);
  };

  return { thresholds, setThreshold, saveAll, saving: mutation.isPending };
}
