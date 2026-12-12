import { Router, type IRouter } from "express";
import { getAuth } from "@clerk/express";
import { query } from "../lib/pg";
import { audit } from "../lib/audit";
import { DEMO_MODE, DEMO_USER } from "../lib/demo";

// Files attached to any record. The browser uploads the file with POST /storage/uploads/request-url and a PUT to the link it gets back,
// then calls POST /attachments with the stored path so the file is listed against the record (a job, a PO, a style, an invoice ...).
const router: IRouter = Router();
const text = (v: unknown, n: number) => String(v === undefined || v === null ? "" : v).trim().slice(0, n);
const ENTITY = /^[a-z][a-z0-9_]{1,39}$/;

const view = (r: any) => ({ id: r.id, entity: r.entity, entityId: r.entity_id, filename: r.filename, mime: r.mime, size: r.size, objectPath: r.object_path, uploadedBy: r.uploaded_by, at: r.at });

router.get("/attachments", async (req, res) => {
  const entity = text(req.query.entity, 40);
  const entityId = text(req.query.entityId, 80);
  if (!ENTITY.test(entity) || !entityId) { res.status(400).json({ error: "An entity and an entityId are required." }); return; }
  try {
    const rows = await query("SELECT * FROM attachments WHERE entity = $1 AND entity_id = $2 ORDER BY id DESC", [entity, entityId]);
    res.json({ attachments: rows.map(view) });
  } catch { res.status(503).json({ error: "Attachments could not be read." }); }
});

router.post("/attachments", async (req, res) => {
  const b = req.body || {};
  const entity = text(b.entity, 40);
  const entityId = text(b.entityId, 80);
  const objectPath = text(b.objectPath, 400);
  const filename = text(b.filename, 200);
  if (!ENTITY.test(entity) || !entityId || !filename) { res.status(400).json({ error: "An entity, an entityId and a filename are required." }); return; }
  if (!objectPath.startsWith("/objects/")) { res.status(400).json({ error: "The file path is not one this app stored." }); return; }
  const size = Math.max(0, Math.min(Number(b.size) || 0, 2_000_000_000));
  const by = DEMO_MODE ? DEMO_USER.username : String(getAuth(req).userId || "");
  try {
    const rows = await query(
      "INSERT INTO attachments (entity, entity_id, filename, mime, size, object_path, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *",
      [entity, entityId, filename, text(b.mime, 120), size, objectPath, by],
    );
    await audit(req, "attachment.add", entity, entityId, undefined, { filename, objectPath });
    res.status(201).json(view(rows[0]));
  } catch { res.status(503).json({ error: "The attachment could not be saved." }); }
});

router.delete("/attachments/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) { res.status(400).json({ error: "Bad attachment." }); return; }
  try {
    const rows = await query("DELETE FROM attachments WHERE id = $1 RETURNING *", [id]);
    if (!rows.length) { res.status(404).json({ error: "That attachment does not exist." }); return; }
    await audit(req, "attachment.remove", rows[0].entity, rows[0].entity_id, { filename: rows[0].filename }, undefined);
    res.json({ ok: true });
  } catch { res.status(503).json({ error: "The attachment could not be removed." }); }
});

export default router;
