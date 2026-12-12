import { z } from "zod";

// The rules an order must meet when it is created or changed through the order routes (om/routes.ts). Pure, so it can be checked without a database (orderRules.check.ts).
// The statuses an order can have (the choices on the order form, and Cancelled which the imports and the open and closed logic use).
export const ORDER_STATUSES = ["Awaiting material", "Material received", "Issued for cutting", "Prepping", "Cut", "On-Line", "Outwork", "Laundry", "Packing", "Production Complete", "Ready to Go", "Part Delivered", "Dispatched", "Paused", "Cancelled"] as const;
const qty = z.preprocess((v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v), z.number({ message: "Quantities must be whole numbers" }).int("Quantities must be whole numbers").min(0, "Quantities cannot be negative").max(10_000_000, "That quantity is too large").nullable());
export const orderStatus = z.string().trim().refine((s) => (ORDER_STATUSES as readonly string[]).includes(s), { message: "Unknown status. Use one of: " + ORDER_STATUSES.join(", ") });
const orderFields = {
  client: z.string().trim().min(1, "The customer is required").max(200),
  deliveryDate: z.string().max(40).nullable(),
  orderNo: z.string().trim().min(1, "The order number is required").max(100),
  styleName: z.string().max(200).nullable(),
  description: z.string().max(500).nullable(),
  colour: z.string().max(200).nullable(),
  orderedQuantity: qty,
  materialDeliveryDate: z.string().max(40).nullable(),
  cutQuantity: qty,
  dispatchedQuantity: qty,
  variances: z.preprocess((v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v), z.number().int().min(-10_000_000).max(10_000_000)),
  garmentType: z.string().max(100).nullable(),
  orderType: z.string().max(50).nullable(),
  status: orderStatus,
  comments: z.string().max(5000).nullable(),
  dispatchedDate: z.string().max(40).nullable(),
  lateReason: z.string().max(500).nullable(),
  noDeliveryDate: z.boolean(),
  trimsOnTime: z.boolean().nullable(),
  productionStartDate: z.string().max(40).nullable(),
  productionEndDate: z.string().max(40).nullable(),
  productionLines: z.array(z.string()),
  priority: z.string().max(40).nullable(),
};
// Create: the customer and the order number must be there; the rest is optional. Update: any of the fields. Both refuse a dispatched quantity above the ordered quantity when both are sent.
const dispatchedWithinOrdered = (o: any) => o.orderedQuantity === undefined || o.dispatchedQuantity === undefined || o.dispatchedQuantity <= o.orderedQuantity;
const dispatchedMsg = { message: "The dispatched quantity cannot be more than the ordered quantity", path: ["dispatchedQuantity"] };
export const createOrderBody = z.object({ ...orderFields }).partial().required({ client: true, orderNo: true }).refine(dispatchedWithinOrdered, dispatchedMsg);
export const updateOrderBody = z.object({ ...orderFields, status: z.string().trim().min(1).max(40) }).partial().refine(dispatchedWithinOrdered, dispatchedMsg);
export const badBody = (e: unknown) => (e instanceof z.ZodError ? e.issues.map((i) => (i.path.length ? i.path.join(".") + ": " : "") + i.message).join(". ") : null);
