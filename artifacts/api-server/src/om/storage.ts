// server/storage.ts — PostgreSQL backend
import { db } from "./db";
import { sql } from "drizzle-orm";
import bcrypt from "./bcryptShim";
import crypto from "crypto";
import type { Order, InsertOrder, User, SafeUser } from "./schema";
import { syncJobFromOrder } from "./jobs";
import { saToday } from "../purchasing/util";
import { sqlList } from "./idList";

// ── Row mapper ────────────────────────────────────────────────────────────────
export let inFullTolerancePct = 0;
export function setInFullTolerance(n: number) {
  inFullTolerancePct = Math.min(100, Math.max(0, Number(n) || 0));
}

// The date an order is judged against for OTIF. A customer-caused move (the customer moved the date) counts, so the new
// date applies. A move caused by us (material late, capacity and so on) does not, so the order keeps the date the
// customer last agreed to. Read from the delivery date change log (order_date_changes); no changes means no difference.
async function loadOtifDates(orderId?: string): Promise<Map<string, string>> {
  const eff = new Map<string, string>();
  try {
    const q: any = orderId
      ? await db.execute(sql`SELECT order_id, old_date, new_date, internal FROM order_date_changes WHERE order_id = ${orderId} ORDER BY changed_at ASC, id ASC`)
      : await db.execute(sql`SELECT order_id, old_date, new_date, internal FROM order_date_changes ORDER BY order_id, changed_at ASC, id ASC`);
    for (const r of q.rows) {
      const id = String(r.order_id);
      if (!eff.has(id)) eff.set(id, r.old_date || "");
      if (!r.internal && r.new_date) eff.set(id, r.new_date);
    }
  } catch {
    /* the log table does not exist yet, so nothing has been moved */
  }
  return eff;
}

function rowToOrder(row: Record<string, any>, otifDates?: Map<string, string>): Order {
  const orderedQty   = Number(row.ordered_quantity) || 0;
  const dispatchedQty = Number(row.dispatched_quantity) || 0;
  const deliveryDate  = row.delivery_date || "";
  const dispatchedDate = row.dispatched_date || null;
  const otifDate = (otifDates && otifDates.get(String(row.id))) || deliveryDate;

  const isOnTimeFull =
    !!dispatchedDate &&
    !!otifDate &&
    dispatchedQty >= orderedQty * (1 - inFullTolerancePct / 100) &&
    new Date(dispatchedDate) <= new Date(otifDate);

  return {
    id: String(row.id),
    client: row.client || "",
    deliveryDate,
    otifDate,
    orderNo: row.order_no || "",
    styleName: row.style_name || "",
    description: row.description || "",
    colour: row.colour || "",
    orderedQuantity: orderedQty,
    materialDeliveryDate: row.material_delivery_date || "",
    cutQuantity: Number(row.cut_quantity) || 0,
    dispatchedQuantity: dispatchedQty,
    balance: orderedQty - dispatchedQty,
    variances: Number(row.variances) || 0,
    garmentType: row.garment_type || "Other",
    orderType: row.order_type || "CMT",
    status: row.status || "On-Line",
    comments: row.comments || null,
    dispatchedDate: dispatchedDate || null,
    isOnTimeFull,
    lateReason: row.late_reason || null,
    noDeliveryDate: row.no_delivery_date ?? false,
    trimsOnTime: row.trims_on_time ?? null,
    productionStartDate: row.production_start_date || null,
    productionEndDate: row.production_end_date || null,
    productionLines: row.production_lines ? String(row.production_lines).split("|").filter(Boolean) : [],
    priority: row.priority || null,
  };
}

function rowToUser(row: Record<string, any>): User {
  return {
    id: Number(row.id),
    email: row.email,
    username: row.username,
    passwordHash: row.password_hash,
    role: row.role || "user",
    createdAt: row.created_at,
  };
}

function rowToSafeUser(row: Record<string, any>): SafeUser {
  const u = rowToUser(row);
  const { passwordHash: _ph, ...safe } = u;
  return safe;
}

// Deletes orders together with the rows that only make sense with them: the critical path, the readiness and quality records, the date change log, the robot plan and the
// units and colours (those go by the foreign key). Run it inside a transaction. A table that does not exist yet is skipped.
// It does NOT delete the documents of other departments (sales orders, purchase orders and their lines, requisitions, cut sheets, receipts, invoices, shipments, aql audits and the like):
// those are business records and someone has to decide what happens to them. Returns how many orders were deleted.
const ORDER_CHILD_TABLES_TEXT_ID = [
  "critical_path_actuals_v2", "critical_path_actuals", "cp_step_details", "cp_order_details", "cp_readiness", "cp_readiness_override", "cp_attachments", "cp_order_template",
  "order_date_changes", "quality_actions", "dc_rejects", "job_card_results", "robot_order_plan",
];
export async function deleteOrderCascade(tx: { execute: (q: any) => Promise<any> }, ids: number[]): Promise<number> {
  if (!ids.length) return 0;
  const textIds = ids.map(String);
  for (const t of ORDER_CHILD_TABLES_TEXT_ID) {
    const ex: any = await tx.execute(sql`SELECT to_regclass(${t}) AS r`);
    if (!ex.rows[0]?.r) continue;
    await tx.execute(sql`DELETE FROM ${sql.identifier(t)} WHERE order_id IN (${sqlList(textIds)})`);
  }
  const d: any = await tx.execute(sql`DELETE FROM orders WHERE id IN (${sqlList(ids)}) RETURNING id`);
  return d.rows ? d.rows.length : Number(d.rowCount) || 0;
}

// ── Storage interface ─────────────────────────────────────────────────────────
export type OrderListOptions = { scope?: "all" | "open" | "recent"; q?: string; limit?: number; offset?: number };
export interface IStorage {
  initialize(): Promise<void>;
  getOrders(opts?: OrderListOptions): Promise<Order[]>;
  getOrdersPage(opts: OrderListOptions): Promise<{ rows: Order[]; total: number }>;
  getOrder(id: string): Promise<Order | undefined>;
  createOrder(data: InsertOrder): Promise<Order>;
  updateOrder(id: string, data: Partial<InsertOrder>): Promise<Order | undefined>;
  deleteOrder(id: string): Promise<boolean>;
  bulkUpdateStatus(ids: string[], status: string): Promise<boolean>;
  // Users
  getUsers(): Promise<SafeUser[]>;
  getUser(id: number): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(email: string, username: string, password: string, role?: string): Promise<SafeUser>;
  updateUser(id: number, data: { email?: string; username?: string; role?: string; password?: string }): Promise<SafeUser | undefined>;
  deleteUser(id: number): Promise<boolean>;
  verifyPassword(user: User, password: string): Promise<boolean>;
  // Password reset tokens
  createPasswordResetToken(userId: number): Promise<string>;
  getUserByResetToken(token: string): Promise<User | undefined>;
  deletePasswordResetToken(token: string): Promise<void>;
}

// ── DatabaseStorage ───────────────────────────────────────────────────────────
export class DatabaseStorage implements IStorage {
  async initialize(): Promise<void> {
    await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS production_start_date text`);
    await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS production_end_date text`);
    await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS production_lines text`);
    await db.execute(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS priority text`);

    // Create users table
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS users (
        id           SERIAL PRIMARY KEY,
        email        VARCHAR(255) NOT NULL UNIQUE,
        username     VARCHAR(100) NOT NULL,
        password_hash TEXT NOT NULL,
        role         VARCHAR(20) NOT NULL DEFAULT 'user',
        created_at   TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);

    // Create password_reset_tokens table
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        token       TEXT PRIMARY KEY,
        user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at  TIMESTAMP NOT NULL
      )
    `);

    // Seed admin account if not present
    const existing = await db.execute(sql`SELECT id FROM users WHERE email = 'admin@demo.example'`);
    if (!existing.rows.length) {
      const seedPw = process.env.ADMIN_SEED_PASSWORD;
      if (!seedPw) { console.log("[storage] ADMIN_SEED_PASSWORD not set; skipping admin seed"); return; }
      const hash = await bcrypt.hash(seedPw, 12);
      await db.execute(sql`
        INSERT INTO users (email, username, password_hash, role)
        VALUES ('admin@demo.example', 'Demo Admin', ${hash}, 'admin')
      `);
      console.log("[storage] Seeded admin user: admin@demo.example");
    }
  }

  // scope "recent": jobs that are still open plus those dispatched in the last 120 days (what a picker needs); "open": only open jobs; "all" (the default) is every job.
  // q searches the order number, customer, style and PO. limit and offset page the answer (getOrdersPage also returns the total).
  private orderWhere(opts: OrderListOptions) {
    const w: any[] = [];
    const closed = sql`(COALESCE(dispatched_date,'') <> '' OR status ~* 'dispatch|cancel')`;
    if (opts.scope === "open") w.push(sql`NOT ${closed}`);
    else if (opts.scope === "recent") { const cutoff = new Date(new Date(saToday() + "T00:00:00Z").getTime() - 120 * 86400000).toISOString().slice(0, 10); w.push(sql`(NOT ${closed} OR COALESCE(NULLIF(dispatched_date,''), delivery_date, '') >= ${cutoff})`); }
    if (opts.q) { const like = "%" + opts.q.replace(/[%_]/g, "\\$&") + "%"; w.push(sql`(order_no ILIKE ${like} OR client ILIKE ${like} OR style_name ILIKE ${like} OR COALESCE(customer_po,'') ILIKE ${like})`); }
    return w.length ? sql` WHERE ${sql.join(w, sql` AND `)}` : sql``;
  }
  async getOrders(opts: OrderListOptions = {}): Promise<Order[]> {
    const page = opts.limit ? sql` LIMIT ${Math.min(opts.limit, 1000)} OFFSET ${Math.max(0, opts.offset || 0)}` : sql``;
    const result = await db.execute(sql`SELECT * FROM orders${this.orderWhere(opts)} ORDER BY id ASC${page}`);
    const otif = await loadOtifDates();
    return result.rows.map((r) => rowToOrder(r, otif));
  }
  async getOrdersPage(opts: OrderListOptions): Promise<{ rows: Order[]; total: number }> {
    const total = Number((await db.execute(sql`SELECT COUNT(*)::int AS n FROM orders${this.orderWhere(opts)}`)).rows[0].n);
    return { rows: await this.getOrders({ ...opts, limit: opts.limit || 100 }), total };
  }

  async getOrder(id: string): Promise<Order | undefined> {
    const numId = parseInt(id, 10);
    if (isNaN(numId)) return undefined;
    const result = await db.execute(sql`SELECT * FROM orders WHERE id = ${numId}`);
    if (!result.rows.length) return undefined;
    return rowToOrder(result.rows[0], await loadOtifDates(String(numId)));
  }

  async createOrder(data: InsertOrder): Promise<Order> {
    const balance = (data.orderedQuantity || 0) - (data.dispatchedQuantity || 0);
    const isOnTimeFull =
      !!data.dispatchedDate &&
      !!data.deliveryDate &&
      (data.dispatchedQuantity || 0) >= (data.orderedQuantity || 0) * (1 - inFullTolerancePct / 100) &&
      new Date(data.dispatchedDate) <= new Date(data.deliveryDate);

    const result = await db.execute(sql`
      INSERT INTO orders (
        client, delivery_date, order_no, style_name, description, colour,
        ordered_quantity, material_delivery_date, cut_quantity, dispatched_quantity,
        balance, variances, garment_type, order_type, status, comments,
        dispatched_date, is_on_time_full, late_reason, no_delivery_date, trims_on_time,
        production_start_date, production_end_date, production_lines, priority
      ) VALUES (
        ${data.client},
        ${data.deliveryDate || ""},
        ${data.orderNo},
        ${data.styleName || ""},
        ${data.description || ""},
        ${data.colour || ""},
        ${data.orderedQuantity || 0},
        ${data.materialDeliveryDate || ""},
        ${data.cutQuantity || 0},
        ${data.dispatchedQuantity || 0},
        ${balance},
        ${data.variances || 0},
        ${data.garmentType || "Other"},
        ${data.orderType || "CMT"},
        ${data.status || "Awaiting material"},
        ${data.comments ?? null},
        ${data.dispatchedDate ?? null},
        ${isOnTimeFull},
        ${data.lateReason ?? null},
        ${data.noDeliveryDate ?? false},
        ${data.trimsOnTime ?? null},
        ${data.productionStartDate ?? null},
        ${data.productionEndDate ?? null}, ${(data.productionLines ?? []).join("|") || null}, ${data.priority ?? null}
      ) RETURNING *
    `);
    // The job's colour and size row, and its customer and style (om/jobs.ts). A job saves even if this cannot run.
    await syncJobFromOrder(Number(result.rows[0].id));
    return rowToOrder(result.rows[0]);
  }

  // Writes only the fields that are in the body, inside one transaction that holds the row lock. Fields that are not sent (the cut and dispatched quantities, the status, the
  // line list ...) keep whatever the floor wrote since the screen was opened. The balance is worked out in SQL from the quantities.
  async updateOrder(id: string, data: Partial<InsertOrder>): Promise<Order | undefined> {
    const numId = parseInt(id, 10);
    if (isNaN(numId)) return undefined;

    const found = await db.transaction(async (tx) => {
      const lockedRes: any = await tx.execute(sql`SELECT * FROM orders WHERE id = ${numId} FOR UPDATE`);
      const cur = lockedRes.rows[0];
      if (!cur) return false;
      const d: any = data || {};
      const set: any[] = [];
      // Text and number columns that are only written when a value (not null) is sent.
      const plain: [string, string][] = [
        ["client", "client"], ["deliveryDate", "delivery_date"], ["orderNo", "order_no"], ["styleName", "style_name"], ["description", "description"], ["colour", "colour"],
        ["materialDeliveryDate", "material_delivery_date"], ["cutQuantity", "cut_quantity"], ["variances", "variances"], ["garmentType", "garment_type"], ["orderType", "order_type"],
        ["status", "status"], ["noDeliveryDate", "no_delivery_date"],
      ];
      for (const [k, col] of plain) if (d[k] !== undefined && d[k] !== null) set.push(sql`${sql.identifier(col)} = ${d[k]}`);
      // Columns that may be cleared by sending null.
      const clearable: [string, string][] = [["comments", "comments"], ["dispatchedDate", "dispatched_date"], ["lateReason", "late_reason"], ["trimsOnTime", "trims_on_time"], ["productionStartDate", "production_start_date"], ["productionEndDate", "production_end_date"], ["priority", "priority"]];
      for (const [k, col] of clearable) if (d[k] !== undefined) set.push(sql`${sql.identifier(col)} = ${d[k]}`);
      if (d.productionLines !== undefined) set.push(sql`production_lines = ${(d.productionLines || []).join("|") || null}`);
      const newOrdered = d.orderedQuantity ?? null, newDispatched = d.dispatchedQuantity ?? null;
      if (newOrdered !== null) set.push(sql`ordered_quantity = ${newOrdered}`);
      if (newDispatched !== null) set.push(sql`dispatched_quantity = ${newDispatched}`);
      if (newOrdered !== null || newDispatched !== null) set.push(sql`balance = COALESCE(${newOrdered}::int, ordered_quantity) - COALESCE(${newDispatched}::int, dispatched_quantity)`);
      // On time and in full is worked out from the locked row with the new values laid over it.
      const orderedQty = Number(newOrdered ?? cur.ordered_quantity) || 0, dispatchedQty = Number(newDispatched ?? cur.dispatched_quantity) || 0;
      const deliveryDate = d.deliveryDate ?? cur.delivery_date ?? "";
      const dispatchedDate = d.dispatchedDate !== undefined ? d.dispatchedDate : cur.dispatched_date;
      const isOnTimeFull = !!dispatchedDate && !!deliveryDate && dispatchedQty >= orderedQty * (1 - inFullTolerancePct / 100) && new Date(dispatchedDate) <= new Date(deliveryDate);
      set.push(sql`is_on_time_full = ${isOnTimeFull}`);
      await tx.execute(sql`UPDATE orders SET ${sql.join(set, sql`, `)} WHERE id = ${numId}`);
      return true;
    });
    if (!found) return undefined;
    await syncJobFromOrder(numId);
    // A job with a size matrix gets its quantities from the matrix, so read the row after the sync.
    const fresh = await db.execute(sql`SELECT * FROM orders WHERE id = ${numId}`);
    return fresh.rows[0] ? rowToOrder(fresh.rows[0], await loadOtifDates(String(numId))) : undefined;
  }

  async deleteOrder(id: string): Promise<boolean> {
    const numId = parseInt(id, 10);
    if (isNaN(numId)) return false;
    return (await db.transaction((tx) => deleteOrderCascade(tx, [numId]))) > 0;
  }

  async bulkUpdateStatus(ids: string[], status: string): Promise<boolean> {
    const numIds = ids.map((id) => parseInt(id, 10)).filter((n) => !isNaN(n));
    if (!numIds.length) return false;
    await db.execute(sql`UPDATE orders SET status = ${status} WHERE id IN (${sqlList(numIds)})`);
    return true;
  }

  // ── User methods ─────────────────────────────────────────────────────────────
  async getUsers(): Promise<SafeUser[]> {
    const result = await db.execute(sql`SELECT id, email, username, role, created_at FROM users ORDER BY id ASC`);
    return result.rows.map(rowToSafeUser);
  }

  async getUser(id: number): Promise<User | undefined> {
    const result = await db.execute(sql`SELECT * FROM users WHERE id = ${id}`);
    if (!result.rows.length) return undefined;
    return rowToUser(result.rows[0]);
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const result = await db.execute(sql`SELECT * FROM users WHERE LOWER(email) = LOWER(${email})`);
    if (!result.rows.length) return undefined;
    return rowToUser(result.rows[0]);
  }

  async createUser(email: string, username: string, password: string, role = "user"): Promise<SafeUser> {
    const hash = await bcrypt.hash(password, 12);
    const result = await db.execute(sql`
      INSERT INTO users (email, username, password_hash, role)
      VALUES (${email}, ${username}, ${hash}, ${role})
      RETURNING id, email, username, role, created_at
    `);
    return rowToSafeUser(result.rows[0]);
  }

  async updateUser(id: number, data: { email?: string; username?: string; role?: string; password?: string }): Promise<SafeUser | undefined> {
    const current = await this.getUser(id);
    if (!current) return undefined;

    const newHash = data.password ? await bcrypt.hash(data.password, 12) : current.passwordHash;
    const result = await db.execute(sql`
      UPDATE users SET
        email         = ${data.email    ?? current.email},
        username      = ${data.username ?? current.username},
        role          = ${data.role     ?? current.role},
        password_hash = ${newHash}
      WHERE id = ${id}
      RETURNING id, email, username, role, created_at
    `);
    if (!result.rows.length) return undefined;
    return rowToSafeUser(result.rows[0]);
  }

  async deleteUser(id: number): Promise<boolean> {
    const result = await db.execute(sql`DELETE FROM users WHERE id = ${id} RETURNING id`);
    return result.rows.length > 0;
  }

  async verifyPassword(user: User, password: string): Promise<boolean> {
    return bcrypt.compare(password, user.passwordHash);
  }

  async createPasswordResetToken(userId: number): Promise<string> {
    const token = crypto.randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    await db.execute(sql`
      DELETE FROM password_reset_tokens WHERE user_id = ${userId}
    `);
    await db.execute(sql`
      INSERT INTO password_reset_tokens (token, user_id, expires_at)
      VALUES (${token}, ${userId}, ${expiresAt.toISOString()})
    `);
    return token;
  }

  async getUserByResetToken(token: string): Promise<User | undefined> {
    const result = await db.execute(sql`
      SELECT u.* FROM users u
      JOIN password_reset_tokens t ON t.user_id = u.id
      WHERE t.token = ${token} AND t.expires_at > NOW()
    `);
    if (!result.rows.length) return undefined;
    return rowToUser(result.rows[0]);
  }

  async deletePasswordResetToken(token: string): Promise<void> {
    await db.execute(sql`DELETE FROM password_reset_tokens WHERE token = ${token}`);
  }
}

export const storage = new DatabaseStorage();
