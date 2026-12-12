// Pure matching of a customer name to products, so it can be checked without React.
// Customer names come from Settings (ref data) while products keep their own plain text copy, and the two can differ
// in case or spacing ("HESTO" and "Hesto "), so an exact comparison lists nothing.
export const normName = (v: unknown): string => String(v ?? "").replace(/\s+/g, " ").trim().toLowerCase();

export function productsForCustomerName<T extends { customer: string }>(products: T[], customer: string): T[] {
  const c = normName(customer);
  return c ? products.filter((p) => normName(p.customer) === c) : [];
}

// Product for an order: same customer, then same garment type, then one name containing the other.
export function matchProductForOrder<T extends { customer: string; garmentType: string }>(products: T[], customer: string, garmentType: string): T | undefined {
  const mine = productsForCustomerName(products, customer);
  const g = normName(garmentType);
  return mine.find((p) => normName(p.garmentType) === g) || (g ? mine.find((p) => normName(p.garmentType).includes(g) || g.includes(normName(p.garmentType))) : undefined);
}
