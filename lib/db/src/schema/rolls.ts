import { pgTable, serial, text, numeric, boolean, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const rollsTable = pgTable("rolls", {
  id: serial("id").primaryKey(),
  rollId: text("roll_id").notNull().unique(),
  type: text("type").notNull(),
  cat: text("cat").notNull().default("STOCK"),
  colour: text("colour").notNull().default(""),
  colCode: text("col_code").default(""),
  fabricCat: text("fabric_cat").default(""),
  len: numeric("len", { precision: 10, scale: 2 }).notNull(),
  remain: numeric("remain", { precision: 10, scale: 2 }).notNull(),
  loc: text("loc").notNull().default("Verulam"),
  supplier: text("supplier").default(""),
  customer: text("customer").default(""),
  po: text("po").default(""),
  cost: numeric("cost", { precision: 10, scale: 2 }).default("0"),
  colourCode: text("colour_code").default(""),
  comp: text("comp").default(""),
  width: text("width").default(""),
  gsm: text("gsm").default(""),
  date: text("date").default(""),
  notes: text("notes").default(""),
  shade: text("shade").default(""),
  storageLoc: text("storage_loc").default(""),
  isRemnant: boolean("is_remnant").default(false),
  sourceRoll: text("source_roll").default(""),
  photoPath: text("photo_path").default(""),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertRollSchema = createInsertSchema(rollsTable).omit({ id: true, createdAt: true });
export type InsertRoll = z.infer<typeof insertRollSchema>;
export type Roll = typeof rollsTable.$inferSelect;
