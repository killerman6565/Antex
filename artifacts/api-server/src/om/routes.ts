import type { IRouter, Express, Request, Response, NextFunction } from "express";
import { storage } from "./storage";
import { z } from "zod";
import { db } from "./db";
import { capacitySettings, capacityHistory } from "./schema";
import { eq, sql } from "drizzle-orm";
import { registerControlPanel, getActiveCustomerNames } from "./controlPanel";
import { registerQuality, whoIs } from "./quality";
import { registerQms } from "./qms";
import { QMS_ENABLED } from "../lib/features";
import { registerJobRoutes } from "./jobs";
import { idList, sqlList } from "./idList";
import { ORDER_STATUSES, orderStatus, createOrderBody, updateOrderBody, badBody } from "./orderRules";
import { registerCpExtras } from "./cpSync";
import { registerPredictionRoutes } from "./prediction";
import { registerSyncImport } from "./syncImport";

const requireAuth = (_req: Request, _res: Response, next: NextFunction) => next();

export function registerOmRoutes(app: IRouter) {
  // Colours, sizes and the job summary (units per size, the summary card).
  registerJobRoutes(app);
  // Critical path at Sync level: calendars, templates, step owners, assignments and the overdue and late-reason reports.
  registerCpExtras(app);
  registerPredictionRoutes(app);
  registerSyncImport(app);
  registerControlPanel(app);
  registerQuality(app);
  if (QMS_ENABLED) registerQms(app);

  // ── Protected order routes ─────────────────────────────────────────────────
  // GET all orders
  // GET orders. No query: every job, as always. ?scope=recent (open jobs and the last 120 days) or ?scope=open, ?q= to search, ?limit= and ?offset= to page.
  // ?paged=1 answers { rows, total } instead of a bare list.
  app.get("/orders", requireAuth, async (req, res) => {
    try {
      const sc = String(req.query.scope || "all");
      const opts = { scope: (sc === "open" || sc === "recent" ? sc : "all") as "all" | "open" | "recent", q: String(req.query.q || "").slice(0, 80), limit: Math.max(0, Number(req.query.limit) || 0), offset: Math.max(0, Number(req.query.offset) || 0) };
      if (req.query.paged === "1") { res.json(await storage.getOrdersPage(opts)); return; }
      // ?orderIds=1,2,3 answers only those orders (the default is still every order).
      const wanted = idList(req.query.orderIds);
      if (wanted) { const all = await storage.getOrders(opts); res.json(all.filter((o) => wanted.includes(String(o.id)))); return; }
      const orders = await storage.getOrders(opts);
      res.json(orders);
    } catch (e: any) {
      console.error("[GET /api/orders]", e.message);
      res.status(500).json({ message: e.message });
    }
  });

  // GET single order by Airtable record ID
  app.get("/orders/:id", requireAuth, async (req, res) => {
    try {
      const order = await storage.getOrder(String(req.params.id));
      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }
      res.json(order);
    } catch (e: any) {
      console.error("[GET /api/orders/:id]", e.message);
      res.status(404).json({ message: "Order not found" });
    }
  });

  // POST create order
  app.post("/orders", requireAuth, async (req, res) => {
    try {
      const parsed = createOrderBody.safeParse(req.body || {});
      if (!parsed.success) { res.status(400).json({ message: badBody(parsed.error) }); return; }
      const order = await storage.createOrder(parsed.data as any);
      res.status(201).json(order);
    } catch (e: any) {
      console.error("[POST /api/orders]", e.message);
      res.status(500).json({ message: e.message });
    }
  });

  // PUT update order
  app.put("/orders/:id", requireAuth, async (req, res) => {
    try {
      const parsed = updateOrderBody.safeParse(req.body || {});
      if (!parsed.success) { res.status(400).json({ message: badBody(parsed.error) }); return; }
      const body: any = parsed.data;
      // A status the order already has is accepted as it is (an older status word must not block an edit of another field); a new one must be on the list.
      if (body.status !== undefined && !(ORDER_STATUSES as readonly string[]).includes(body.status)) {
        const cur = await storage.getOrder(String(req.params.id));
        if (!cur || cur.status !== body.status) { res.status(400).json({ message: "status: Unknown status. Use one of: " + ORDER_STATUSES.join(", ") }); return; }
      }
      const order = await storage.updateOrder(String(req.params.id), body);
      if (!order) {
        res.status(404).json({ message: "Order not found" });
        return;
      }
      res.json(order);
    } catch (e: any) {
      console.error("[PUT /api/orders/:id]", e.message);
      res.status(500).json({ message: e.message });
    }
  });

  // DELETE order
  app.delete("/orders/:id", requireAuth, async (req, res) => {
    try {
      const success = await storage.deleteOrder(String(req.params.id));
      if (!success) {
        res.status(404).json({ message: "Order not found" });
        return;
      }
      res.status(204).send();
    } catch (e: any) {
      console.error("[DELETE /api/orders/:id]", e.message);
      res.status(500).json({ message: e.message });
    }
  });

  // PATCH bulk status — string IDs from Airtable
  app.patch("/orders/bulk-status", requireAuth, async (req, res) => {
    try {
      const schema = z.object({ ids: z.array(z.string().regex(/^\d+$/, "Order ids are numbers")).max(1000), status: orderStatus });
      const p = schema.safeParse(req.body);
      if (!p.success) { res.status(400).json({ message: badBody(p.error) }); return; }
      const { ids, status } = p.data;
      const success = await storage.bulkUpdateStatus(ids, status);
      res.json({ success });
    } catch (e: any) {
      console.error("[PATCH /api/orders/bulk-status]", e.message);
      res.status(500).json({ message: e.message });
    }
  });

  // ── Capacity Settings ───────────────────────────────────────────────────────
  app.get("/capacity/settings", requireAuth, async (_req, res) => {
    try {
      const rows = await db.select().from(capacitySettings).where(eq(capacitySettings.id, 1));
      if (!rows.length) {
        await db.insert(capacitySettings).values({ id: 1, weeklyCapacity: 24000, guaranteedUnits: 80000 }).onConflictDoNothing();
        res.json({ weeklyCapacity: 24000, guaranteedUnits: 80000 });
        return;
      }
      res.json({ weeklyCapacity: rows[0].weeklyCapacity, guaranteedUnits: rows[0].guaranteedUnits });
    } catch (e: any) {
      console.error("[GET /api/capacity/settings]", e.message);
      res.status(500).json({ message: e.message });
    }
  });

  app.put("/capacity/settings", requireAuth, async (req, res) => {
    try {
      const body = z.object({
        weeklyCapacity:   z.number().int().min(1).optional(),
        guaranteedUnits: z.number().int().min(0).optional(),
      }).parse(req.body);
      const set: Record<string, any> = {};
      if (body.weeklyCapacity   !== undefined) set.weeklyCapacity   = body.weeklyCapacity;
      if (body.guaranteedUnits !== undefined) set.guaranteedUnits = body.guaranteedUnits;
      await db
        .insert(capacitySettings)
        .values({ id: 1, weeklyCapacity: 24000, guaranteedUnits: 80000, ...set })
        .onConflictDoUpdate({ target: capacitySettings.id, set });
      res.json(set);
    } catch (e: any) {
      console.error("[PUT /api/capacity/settings]", e.message);
      res.status(400).json({ message: e.message });
    }
  });

  // ── Capacity History ────────────────────────────────────────────────────────
  app.get("/capacity/history", requireAuth, async (_req, res) => {
    try {
      const rows = await db.select().from(capacityHistory);
      rows.sort((a, b) => a.monthKey.localeCompare(b.monthKey));
      res.json(rows);
    } catch (e: any) {
      console.error("[GET /api/capacity/history]", e.message);
      res.status(500).json({ message: e.message });
    }
  });

  app.post("/capacity/history/bulk", requireAuth, async (req, res) => {
    try {
      const rowSchema = z.object({
        monthKey:    z.string().regex(/^\d{4}-\d{2}$/),
        month:       z.string(),
        workingDays: z.number().int(),
        capacity:    z.number().int(),
        other:       z.number().int(),
        keyCustomer:      z.number().int(),
        buffer:      z.number().int(),
        savedAt:     z.number(),
      });
      const rows = z.array(rowSchema).parse(req.body);
      if (!rows.length) {
        res.json({ upserted: 0 });
        return;
      }
      for (const row of rows) {
        await db
          .insert(capacityHistory)
          .values(row)
          .onConflictDoUpdate({
            target: capacityHistory.monthKey,
            set: {
              month:       row.month,
              workingDays: row.workingDays,
              capacity:    row.capacity,
              other:       row.other,
              keyCustomer:      row.keyCustomer,
              buffer:      row.buffer,
              savedAt:     row.savedAt,
            },
          });
      }
      res.json({ upserted: rows.length });
    } catch (e: any) {
      console.error("[POST /api/capacity/history/bulk]", e.message);
      res.status(400).json({ message: e.message });
    }
  });

  // ── Delivery date changes ───────────────────────────────────────────────────
  // Customers move delivery dates after an order is booked. Every change is logged with who, when and why, so the
  // order keeps its history instead of the old date silently disappearing.
  const dateChangeReady = db.execute(sql`
    CREATE TABLE IF NOT EXISTS order_date_changes (
      id         SERIAL PRIMARY KEY,
      order_id   TEXT NOT NULL,
      old_date   TEXT NOT NULL DEFAULT '',
      new_date   TEXT NOT NULL DEFAULT '',
      reason     TEXT NOT NULL,
      notes      TEXT NOT NULL DEFAULT '',
      changed_by TEXT NOT NULL DEFAULT '',
      changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `).then(() => db.execute(sql`ALTER TABLE order_date_changes ADD COLUMN IF NOT EXISTS internal BOOLEAN NOT NULL DEFAULT FALSE`));
  dateChangeReady.catch((e: any) => console.error("[om] order_date_changes init failed:", e.message));
  const isIsoDay = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

  // ?orderIds=1,2,3 answers only the changes of those orders (the default is every change).
  app.get("/order-date-changes", requireAuth, async (req, res) => {
    try {
      await dateChangeReady;
      const wanted = idList(req.query.orderIds);
      const where = wanted ? sql` WHERE order_id IN (${sqlList(wanted)})` : sql``;
      const r: any = await db.execute(sql`SELECT id, order_id, old_date, new_date, reason, notes, changed_by, changed_at, internal FROM order_date_changes${where} ORDER BY changed_at DESC, id DESC`);
      res.json(r.rows.map((x: any) => ({
        id: x.id, orderId: x.order_id, oldDate: x.old_date, newDate: x.new_date, reason: x.reason, notes: x.notes, by: x.changed_by, at: new Date(x.changed_at).toISOString(), internal: !!x.internal,
      })));
    } catch (e: any) {
      console.error("[GET /api/order-date-changes]", e.message);
      res.status(500).json({ message: e.message });
    }
  });

  app.post("/order-date-changes", requireAuth, async (req, res) => {
    try {
      await dateChangeReady;
      const b = req.body || {};
      const orderId = String(b.orderId || "").trim();
      const reason = String(b.reason || "").trim().slice(0, 120);
      const notes = String(b.notes || "").trim().slice(0, 500);
      const oldDate = b.oldDate ? String(b.oldDate) : "";
      const newDate = b.newDate ? String(b.newDate) : "";
      if (!orderId) { res.status(400).json({ message: "orderId is required" }); return; }
      if (!reason) { res.status(400).json({ message: "Choose a reason for the date change" }); return; }
      if (/^other/i.test(reason) && !notes) { res.status(400).json({ message: "Add notes when the reason is Other" }); return; }
      if ((oldDate && !isIsoDay(oldDate)) || (newDate && !isIsoDay(newDate))) { res.status(400).json({ message: "Dates must be YYYY-MM-DD" }); return; }
      if (oldDate === newDate) { res.status(400).json({ message: "The date has not changed" }); return; }
      // Who caused the move decides which date OTIF uses: a customer move counts, our own delay does not.
      const cause = String(b.cause || "customer");
      if (cause !== "customer" && cause !== "internal") { res.status(400).json({ message: "Say whether the customer or we caused the move" }); return; }
      const by = await whoIs(req);
      await db.execute(sql`INSERT INTO order_date_changes (order_id, old_date, new_date, reason, notes, changed_by, internal) VALUES (${orderId}, ${oldDate}, ${newDate}, ${reason}, ${notes}, ${by}, ${cause === "internal"})`);
      res.status(201).json({ ok: true });
    } catch (e: any) {
      console.error("[POST /api/order-date-changes]", e.message);
      res.status(500).json({ message: e.message });
    }
  });

  // Health check (public)
  // -- Factory capacity: avg monthly capacity and % allocation per client --
  const fcReady = db.execute(sql`
    CREATE TABLE IF NOT EXISTS factory_capacity_settings (
      id               INTEGER PRIMARY KEY DEFAULT 1,
      monthly_capacity INTEGER NOT NULL DEFAULT 0,
      allocations      TEXT NOT NULL DEFAULT '{}',
      updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  let FC_CLIENTS: string[] = [];
  fcReady.catch((e: any) => console.error("[om] factory capacity init failed:", e.message));

  app.get("/factory-capacity", requireAuth, async (_req, res) => {
    try {
      await fcReady; FC_CLIENTS = await getActiveCustomerNames();
      const result: any = await db.execute(sql`SELECT monthly_capacity, allocations FROM factory_capacity_settings WHERE id = 1`);
      const row = result.rows[0];
      const parsed = row ? JSON.parse(row.allocations || "{}") : {};
      const allocations: Record<string, number> = {};
      for (const c of FC_CLIENTS) allocations[c] = Number(parsed[c]) || 0;
      res.json({ monthlyCapacity: row ? Number(row.monthly_capacity) : 0, allocations });
    } catch (err: any) {
      res.status(500).json({ message: err.message || "Failed to load capacity settings" });
    }
  });

  app.put("/factory-capacity", requireAuth, async (req, res) => {
    try {
      await fcReady; FC_CLIENTS = await getActiveCustomerNames();
      const monthlyCapacity = Math.round(Number(req.body?.monthlyCapacity));
      const allocations: Record<string, number> = {};
      for (const c of FC_CLIENTS) allocations[c] = Number(req.body?.allocations?.[c]) || 0;
      const total = FC_CLIENTS.reduce((s, c) => s + allocations[c], 0);
      if (!Number.isFinite(monthlyCapacity) || monthlyCapacity < 0) { res.status(400).json({ message: "Monthly capacity must be 0 or more" }); return; }
      if (FC_CLIENTS.some((c) => allocations[c] < 0 || allocations[c] > 100) || total > 100) {
        res.status(400).json({ message: "Allocations must be between 0 and 100% and total no more than 100%" });
        return;
      }
      const json = JSON.stringify(allocations);
      await db.execute(sql`
        INSERT INTO factory_capacity_settings (id, monthly_capacity, allocations, updated_at)
        VALUES (1, ${monthlyCapacity}, ${json}, NOW())
        ON CONFLICT (id) DO UPDATE SET monthly_capacity = EXCLUDED.monthly_capacity, allocations = EXCLUDED.allocations, updated_at = NOW()
      `);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ message: err.message || "Failed to save" });
    }
  });

  app.get("/health", (_req, res) => res.json({ ok: true, ts: Date.now() }));
}
