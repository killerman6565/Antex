import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

export type KanbanSettings = { defaultQty: number };

const DEFAULTS: KanbanSettings = { defaultQty: 88 };
const QUERY_KEY = ["/api/settings/kanban"];

export function useKanbanSettings() {
  const queryClient = useQueryClient();

  const { data: kanbanSettings = DEFAULTS } = useQuery<KanbanSettings>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const r = await fetch("/api/settings/kanban");
      if (!r.ok) throw new Error("Failed to load kanban settings");
      const data = await r.json();
      return { ...DEFAULTS, ...data };
    },
  });

  const mutation = useMutation({
    mutationFn: async (next: KanbanSettings) => {
      const r = await fetch("/api/settings/kanban", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!r.ok) throw new Error("Failed to save kanban settings");
      return r.json();
    },
    onSuccess: (_data, variables) => {
      queryClient.setQueryData(QUERY_KEY, variables);
    },
  });

  const setDefaultQty = (qty: number) => {
    mutation.mutate({ ...kanbanSettings, defaultQty: qty > 0 ? qty : DEFAULTS.defaultQty });
  };

  return { kanbanSettings, setDefaultQty, saving: mutation.isPending };
}
