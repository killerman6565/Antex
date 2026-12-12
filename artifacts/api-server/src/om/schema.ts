import { z } from "zod";
import { pgTable, serial, integer, varchar, bigint, text, timestamp, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

// Order uses Airtable string record IDs (e.g. "recXXXXXX")
export type Order = {
  id: string;
  client: string;
  deliveryDate: string;
  orderNo: string;
  styleName: string;
  description: string;
  colour: string;
  orderedQuantity: number;
  materialDeliveryDate: string;
  cutQuantity: number;
  dispatchedQuantity: number;
  balance: number;
  variances: number;
  garmentType: string;
  orderType: string;
  status: string;
  comments: string | null;
  dispatchedDate: string | null;
  isOnTimeFull: boolean;
  // The date OTIF is judged against: the delivery date, kept at the original when we (not the customer) moved it.
  otifDate?: string;
  lateReason: string | null;
  noDeliveryDate: boolean;
  trimsOnTime: boolean | null;
  productionStartDate: string | null;
  productionEndDate: string | null;
  productionLines: string[];
  priority: string | null;
};

// Customers available on the order form
export const CUSTOMERS: string[] = ["Northwind Apparel", "Bluecrest Workwear", "Summit Uniforms"];

// Order priority options
export const PRIORITIES = ["Low", "Medium", "High"] as const;

// Production lines an order can run on (one or more)
export const PRODUCTION_LINES = ["Line 1", "Line 2", "Line 3", "Model Line 1", "Model Line 2"] as const;

export const insertOrderSchema = z.object({
  client: z.string().min(1),
  deliveryDate: z.string(),
  orderNo: z.string().min(1),
  styleName: z.string(),
  description: z.string().default(""),
  colour: z.string(),
  orderedQuantity: z.number().int(),
  materialDeliveryDate: z.string(),
  cutQuantity: z.number().int().default(0),
  dispatchedQuantity: z.number().int().default(0),
  variances: z.number().int().default(0),
  garmentType: z.string().default("Other"),
  orderType: z.string().default("CMT"),
  status: z.string(),
  comments: z.string().optional().nullable(),
  dispatchedDate: z.string().optional().nullable(),
  lateReason: z.string().optional().nullable(),
  noDeliveryDate: z.boolean().optional().default(false),
  trimsOnTime: z.boolean().optional().nullable(),
  productionStartDate: z.string().optional().nullable(),
  productionEndDate: z.string().optional().nullable(),
  productionLines: z.array(z.string()).optional(),
  priority: z.string().optional().nullable(),
});

export type InsertOrder = z.infer<typeof insertOrderSchema>;

// ── Capacity Settings ─────────────────────────────────────────────────────────
// Single-row table (id=1 always). Stores the global weekly boxer capacity.
export const capacitySettings = pgTable("capacity_settings", {
  id:                serial("id").primaryKey(),
  weeklyCapacity:    integer("weekly_capacity").notNull().default(24000),
  guaranteedUnits:  integer("guaranteed_units").notNull().default(80000),
});

export type CapacitySettings = typeof capacitySettings.$inferSelect;

// ── Capacity History ──────────────────────────────────────────────────────────
// One row per calendar month (monthKey = "yyyy-MM"). Upserted on each render.
export const capacityHistory = pgTable("capacity_history", {
  monthKey:    varchar("month_key", { length: 7 }).primaryKey(), // "yyyy-MM"
  month:       varchar("month", { length: 20 }).notNull(),       // "Jan 2026"
  workingDays: integer("working_days").notNull(),
  capacity:    integer("capacity").notNull(),
  other:       integer("other").notNull().default(0),
  keyCustomer:      integer("key_customer").notNull().default(0),
  buffer:      integer("buffer").notNull().default(0),
  savedAt:     bigint("saved_at", { mode: "number" }).notNull(),
});

export type CapacityHistoryRow = typeof capacityHistory.$inferSelect;

// ── Users ─────────────────────────────────────────────────────────────────────
export const users = pgTable("users", {
  id:           serial("id").primaryKey(),
  email:        varchar("email", { length: 255 }).notNull().unique(),
  username:     varchar("username", { length: 100 }).notNull(),
  passwordHash: text("password_hash").notNull(),
  role:         varchar("role", { length: 20 }).notNull().default("user"),
  createdAt:    timestamp("created_at").notNull().defaultNow(),
});

export const insertUserSchema = createInsertSchema(users).omit({ id: true, createdAt: true, passwordHash: true }).extend({
  password: z.string().min(6),
});

export type User = typeof users.$inferSelect;
export type InsertUser = z.infer<typeof insertUserSchema>;
export type SafeUser = Omit<User, "passwordHash">;
