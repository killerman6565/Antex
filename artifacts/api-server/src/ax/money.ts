// Prices and costs leave the server only for people with ax.money. One filter for every Antex answer, so a new screen cannot leak them by being forgotten.
import type { RequestHandler } from "express";
import { DEMO_MODE } from "../lib/demo";
import { hasPerm } from "../lib/permissionMap";

const MONEY = new Set([
  "price", "pricePerM", "pricePerKg", "price_per_kg", "price_per_m", "priceSource", "priceAt", "listPrice", "nextPrice", "unitCost", "unit_cost", "partsCost", "cost", "costPerM",
  "estCostPerM", "yarnCost", "machineCost", "totalCost", "lostCost", "stopCost", "plannedCost", "unplannedCost", "annualCost", "annualised", "quotedPerM", "quotedTotal", "marginPct",
  "gapCostWeek", "gapCostYear", "pointValue", "pointWeek", "yearlyCost", "ownCost", "yearlyRunningCost", "minuteRate", "lastValue", "costOfPriced",
]);
// "value" is a rand figure on these pages only; elsewhere it is a setting or a quality reading
const VALUE_IS_MONEY = /^\/(purchasing|finished|dispatch)\b/;

function strip(x: unknown, value: boolean): unknown {
  if (Array.isArray(x)) return x.map((v) => strip(v, value));
  if (!x || typeof x !== "object" || typeof (x as { toJSON?: unknown }).toJSON === "function") return x;   // dates and the like stay as they are
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x)) if (!MONEY.has(k) && !(value && k === "value")) out[k] = strip(v, value);
  return out;
}

export const hideMoney: RequestHandler = (req, res, next) => {
  const send = res.json.bind(res), value = VALUE_IS_MONEY.test(req.path);
  res.json = ((body: unknown) => send(DEMO_MODE || hasPerm((res.locals.perms as string[] | undefined) ?? [], "ax.money") ? body : strip(body, value))) as typeof res.json;
  next();
};
