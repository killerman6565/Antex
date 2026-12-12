import { useState, useEffect, useCallback } from "react";
import { FABRIC_TYPES } from "@/lib/constants";

export type PriceEntry = { price: number; garmentType: string };
export type PriceMap = Record<string, PriceEntry>;

const API_BASE = "/api";

async function fetchPrices(): Promise<PriceMap> {
  try {
    const res = await fetch(`${API_BASE}/pricing`);
    if (!res.ok) return {};
    return await res.json();
  } catch { return {}; }
}

async function savePrices(prices: PriceMap): Promise<void> {
  await fetch(`${API_BASE}/pricing`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(prices),
  });
}

async function fetchFabricTypesFromStock(): Promise<string[]> {
  try {
    const res = await fetch(`${API_BASE}/reference/fabric-types`);
    if (!res.ok) return [];
    return await res.json();
  } catch { return []; }
}

export function usePricing() {
  const [prices, setPricesState] = useState<PriceMap>({});
  const [saving, setSaving] = useState(false);
  const [stockTypes, setStockTypes] = useState<string[]>([]);

  useEffect(() => {
    fetchPrices().then(setPricesState);
    fetchFabricTypesFromStock().then(setStockTypes);
  }, []);

  const saveAllPrices = useCallback(async (localPrices: PriceMap): Promise<void> => {
    setSaving(true);
    try {
      await savePrices(localPrices);
      setPricesState(localPrices);
    } finally { setSaving(false); }
  }, []);

  // Backwards-compat flat price map for dashboard value calcs
  const flatPrices: Record<string, number> = Object.fromEntries(
    Object.entries(prices).map(([t, v]) => [t, v.price])
  );

  const allTypes = Array.from(new Set([...FABRIC_TYPES, ...stockTypes])).sort();

  return { prices, flatPrices, saveAllPrices, allTypes, saving };
}
