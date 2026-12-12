import { pgTable, serial, text, numeric, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const discrepanciesTable = pgTable("discrepancies", {
  id: serial("id").primaryKey(),
  date: text("date").notNull(),
  rollId: text("roll_id").notNull(),
  expected: numeric("expected", { precision: 10, scale: 2 }).notNull(),
  actual: numeric("actual", { precision: 10, scale: 2 }).notNull(),
  variance: numeric("variance", { precision: 10, scale: 2 }).notNull(),
  raisedBy: text("raised_by").default(""),
  status: text("status").notNull().default("OPEN"),
  notes: text("notes").default(""),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertDiscrepancySchema = createInsertSchema(discrepanciesTable).omit({ id: true, createdAt: true });
export type InsertDiscrepancy = z.infer<typeof insertDiscrepancySchema>;
export type Discrepancy = typeof discrepanciesTable.$inferSelect;
