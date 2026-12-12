import { sql, num, txt } from "./client.js";

export const pricingDb = {
  async getAll(): Promise<Record<string, { price: number; garmentType: string }>> {
    const rows = await sql("SELECT data FROM fabric_prices ORDER BY fabric_type");
    const result: Record<string, { price: number; garmentType: string }> = {};
    for (const { data: row } of rows) {
      if (row.fabricType) {
        result[row.fabricType] = { price: row.pricePerMetre ?? 0, garmentType: row.garmentType ?? "Other" };
      }
    }
    return result;
  },

  async upsertMany(entries: { fabricType: string; pricePerMetre: number; garmentType: string }[]): Promise<void> {
    for (const e of entries) {
      if (!e.fabricType) continue;
      await sql(
        "INSERT INTO fabric_prices (fabric_type, price_per_metre, garment_type, data) VALUES ($1, $2, $3, $4::jsonb) " +
          "ON CONFLICT (fabric_type) DO UPDATE SET price_per_metre = EXCLUDED.price_per_metre, garment_type = EXCLUDED.garment_type, data = EXCLUDED.data",
        [e.fabricType, num(e.pricePerMetre), txt(e.garmentType), JSON.stringify(e)],
      );
    }
  },
};
