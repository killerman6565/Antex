import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const receivingsTable = pgTable("receivings", {
  id: serial("id").primaryKey(),
  date: text("date").notNull(),
  supplier: text("supplier").notNull(),
  dn: text("dn").default(""),
  receivedBy: text("received_by").default(""),
  mode: text("mode").notNull().default("STOCK"),
  customer: text("customer").default(""),
  location: text("location").default("Verulam"),
  lineCount: integer("line_count").notNull().default(0),
  discCount: integer("disc_count").notNull().default(0),
  qcColour: text("qc_colour").default(""),
  qcShade: text("qc_shade").default(""),
  qcWidth: text("qc_width").default(""),
  qcPackaging: text("qc_packaging").default(""),
  qcNotes: text("qc_notes").default(""),
  qcInspector: text("qc_inspector").default(""),
  qcSupervisor: text("qc_supervisor").default(""),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertReceivingSchema = createInsertSchema(receivingsTable).omit({ id: true, createdAt: true });
export type InsertReceiving = z.infer<typeof insertReceivingSchema>;
export type Receiving = typeof receivingsTable.$inferSelect;
