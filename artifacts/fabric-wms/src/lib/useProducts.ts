import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { productsForCustomerName } from "./productMatch";

// A Product is one customer's specific garment - e.g. "Karoo Outfitters / Work Shirt" and
// "Delta Trucks / Work Shirt" are two different Products, each with its own fabric yield
// and its own kanban replenishment numbers, even though the garment name matches.
export const GARMENT_CATEGORIES = [
  // Casual and uniform
  "Top", "T-shirt", "Vest", "Hoodie", "Sweatshirt", "Golfer / polo", "Shirt", "Blouse", "Jacket", "Bodywarmer", "Dress", "Skirt", "Leggings", "Shorts", "Joggers", "Trousers",
  // Workwear
  "Workwear shirt", "Workwear golfer", "Workwear jacket", "Workwear pants", "Workwear shorts", "Workwear skirt", "Cargo pants", "Overall", "Dust coat", "Apron", "Hi-vis vest", "Hi-vis jacket",
  // Other
  "Underwear", "Swimwear", "Other",
]

export type Product = {
  id: string;
  customer: string;
  garmentType: string;
  garmentCategory?: string;
  fabricType: string;
  quality?: string;
  yieldMetres: number;
  minStock: number;
  reorderQty: number;
  qtyPerKanban: number;
  currentQty: number;
  incoming: boolean;
};

export type DispatchLogEntry = {
  id: string;
  productId: string;
  customer: string;
  garmentType: string;
  qty: number;
  date: string;
};

const QUERY_KEY = ["/api/settings/products"];
const LOG_QUERY_KEY = ["/api/settings/dispatch-log"];

function makeId() {
  return `p_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function withDefaults(p: any): Product {
  return {
    id: p.id,
    customer: p.customer,
    garmentType: p.garmentType,
    garmentCategory: p.garmentCategory ?? "",
    fabricType: p.fabricType ?? "",
    quality: p.quality ?? "",
    yieldMetres: p.yieldMetres ?? 0,
    minStock: p.minStock ?? 0,
    reorderQty: p.reorderQty ?? 0,
    qtyPerKanban: p.qtyPerKanban ?? 88,
    currentQty: p.currentQty ?? 0,
    incoming: p.incoming ?? false,
  };
}

export function useProducts() {
  const queryClient = useQueryClient();

  const { data: products = [] } = useQuery<Product[]>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const r = await fetch("/api/settings/products");
      if (!r.ok) throw new Error("Failed to load products");
      const data = await r.json();
      return Array.isArray(data) ? data.map(withDefaults) : [];
    },
  });

  const { data: dispatchLog = [] } = useQuery<DispatchLogEntry[]>({
    queryKey: LOG_QUERY_KEY,
    queryFn: async () => {
      const r = await fetch("/api/settings/dispatch-log");
      if (!r.ok) throw new Error("Failed to load dispatch log");
      const data = await r.json();
      return Array.isArray(data) ? data : [];
    },
  });

  const mutation = useMutation({
    mutationFn: async (next: Product[]) => {
      const r = await fetch("/api/settings/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!r.ok) throw new Error("Failed to save products");
      return r.json();
    },
    onSuccess: (_data, variables) => {
      queryClient.setQueryData(QUERY_KEY, variables);
    },
  });

  const logMutation = useMutation({
    mutationFn: async (next: DispatchLogEntry[]) => {
      const r = await fetch("/api/settings/dispatch-log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!r.ok) throw new Error("Failed to save dispatch log");
      return r.json();
    },
    onSuccess: (_data, variables) => {
      queryClient.setQueryData(LOG_QUERY_KEY, variables);
    },
  });

  const addProduct = (input: { customer: string; garmentType: string; fabricType?: string; yieldMetres?: number; minStock?: number; reorderQty?: number; qtyPerKanban?: number }) => {
    const trimmed = input.garmentType.trim();
    if (!trimmed) return;
    const next: Product = withDefaults({
      id: makeId(),
      customer: input.customer,
      garmentType: trimmed,
      fabricType: input.fabricType || "",
      yieldMetres: input.yieldMetres,
      minStock: input.minStock,
      reorderQty: input.reorderQty,
      qtyPerKanban: input.qtyPerKanban,
    });
    mutation.mutate([...products, next]);
  };

  const updateProduct = (id: string, patch: Partial<Omit<Product, "id">>) => {
    mutation.mutate(products.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const removeProduct = (id: string) => {
    mutation.mutate(products.filter((p) => p.id !== id));
  };

  const productsForCustomer = (customer: string) => productsForCustomerName(products, customer);

  // Positive delta = stock received in; negative delta = stock dispatched out.
  // Clamped at 0 - you can't issue more than is on the shelf. Every dispatch
  // (negative delta) is appended to the dispatch log, which is what the
  // Glenday Sieve classification is built from.
  const adjustStock = (id: string, delta: number) => {
    const product = products.find((p) => p.id === id);
    if (!product) return;
    const nextQty = Math.max(0, product.currentQty + delta);
    const actualDelta = nextQty - product.currentQty;
    const patch: Partial<Product> = { currentQty: nextQty };
    if (delta > 0 && product.incoming) patch.incoming = false;
    mutation.mutate(products.map((p) => (p.id === id ? { ...p, ...patch } : p)));

    if (actualDelta < 0) {
      const entry: DispatchLogEntry = {
        id: `d_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        productId: product.id,
        customer: product.customer,
        garmentType: product.garmentType,
        qty: Math.abs(actualDelta),
        date: new Date().toISOString(),
      };
      logMutation.mutate([...dispatchLog, entry]);
    }
  };

  const toggleIncoming = (id: string) => {
    mutation.mutate(products.map((p) => (p.id === id ? { ...p, incoming: !p.incoming } : p)));
  };

  return {
    products,
    addProduct,
    updateProduct,
    removeProduct,
    productsForCustomer,
    adjustStock,
    toggleIncoming,
    dispatchLog,
    saving: mutation.isPending,
  };
}
