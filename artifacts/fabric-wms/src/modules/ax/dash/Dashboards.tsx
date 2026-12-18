import { Suspense, lazy, type ComponentType } from "react";
import { PageHead } from "@/components/erp";

// /dash/:mod opens one dashboard. Each is its own file in this folder (Orders.tsx, Planning.tsx ...), found by import.meta.glob,
// so a missing file shows a plain message here and never breaks the build.
const found = import.meta.glob("./*.tsx") as Record<string, () => Promise<{ default: ComponentType }>>;
const NAMES: Record<string, string> = { management: "Management", orders: "Orders", planning: "Planning", floor: "Floor", quality: "Quality", stock: "Stock", money: "Performance", people: "People" };
const cache: Record<string, ComponentType> = {};
const pick = (mod: string): ComponentType | null => {
  const file = "./" + (NAMES[mod] || "") + ".tsx"; const loader = found[file]; if (!NAMES[mod] || !loader) return null;
  return (cache[mod] ||= lazy(loader));
};

export default function Dashboards({ mod }: { mod: string }) {
  const C = pick(mod);
  if (!C) return <><PageHead title="Dashboard" /><p className="text-sm text-gray-600">There is no dashboard called "{mod}".</p></>;
  return <Suspense fallback={<p className="text-sm text-gray-500" role="status">Loading...</p>}><C /></Suspense>;
}
