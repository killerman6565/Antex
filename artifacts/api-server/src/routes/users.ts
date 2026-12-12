import { Router, type IRouter } from "express";
import { getAuth } from "@clerk/express";
import { CreateManagedUserBody, ListManagedUsersQueryParams, UpdateManagedUserRoleBody, ResetManagedUserPasswordBody } from "@workspace/api-zod";
import { accounts, AccountError } from "../lib/account-service.js";
import { accountFailure, requireAdmin } from "../lib/authorization.js";
import { withRoleLock } from "../lib/role-lock.js";
import { DEMO_MODE, DEMO_USER } from "../lib/demo.js";
import { ROLES, ROLE_LABELS, SPECIAL, MODULES, isRole } from "../lib/permissionMap.js";
import { allUserRoles, permsFor, rolesFor, setRoles } from "../lib/userRoles.js";
import { audit } from "../lib/audit.js";
import { hashPin, isValidPin } from "../lib/tabletPin.js";
import { DEPARTMENTS } from "../lib/departments.js";

const router: IRouter = Router();
router.get("/auth/permissions", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (DEMO_MODE) { res.json({ userId: DEMO_USER.id, username: DEMO_USER.username, role: "admin", isAdmin: true, roles: ["admin"], perms: ["*"], stationId: "" }); return; }
  try {
    const p = await accounts.permissions(getAuth(req).userId!);
    const r = await rolesFor(p.userId);
    res.json({ ...p, roles: p.isAdmin ? ["admin"] : r.roles, perms: await permsFor(p.userId, p.isAdmin), stationId: r.stationId });
  }
  catch (error) { accountFailure(res, error); }
});
router.use("/admin", requireAdmin);
router.get("/admin/users", async (req, res) => {
  const parsed = ListManagedUsersQueryParams.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: "Invalid search or pagination." }); return; }
  try { const { search, offset, limit } = parsed.data; res.json(await accounts.list(search, offset, limit)); }
  catch (error) { accountFailure(res, error); }
});
router.post("/admin/users", async (req, res) => {
  const parsed = CreateManagedUserBody.strict().safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Use a 4–64 character username (letters, digits, _ or -) and a password of 8–256 characters, or select Generate password." }); return; }
  try { res.status(201).json(await accounts.create(parsed.data)); }
  catch (error) { accountFailure(res, error); }
});
router.patch("/admin/users/:userId/role", async (req, res) => {
  const parsed = UpdateManagedUserRoleBody.strict().safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: "Choose admin or standard." }); return; }
  try {
    const result = await withRoleLock(() => accounts.changeRole(getAuth(req).userId!, String(req.params.userId), parsed.data.role));
    res.json(result);
  } catch (error) { accountFailure(res, error); }
});
// What roles exist, what they are called and which permissions the app knows, for the roles screen.
router.get("/admin/roles", (_req, res) => {
  res.json({ roles: ROLES.map((id) => ({ id, label: ROLE_LABELS[id] })), modules: MODULES, special: SPECIAL, departments: DEPARTMENTS.map((d) => ({ key: d.key, label: d.label, kinds: d.kinds, roles: d.roles })) });
});
// The roles each person has been given, keyed by Clerk user id.
router.get("/admin/user-roles", async (_req, res) => {
  try { res.json({ users: await allUserRoles() }); }
  catch { res.status(503).json({ error: "Roles could not be read." }); }
});
router.put("/admin/users/:userId/roles", async (req, res) => {
  const body = req.body || {};
  const roles: string[] = Array.isArray(body.roles) ? body.roles.map(String) : [];
  if (roles.some((r) => !isRole(r))) { res.status(400).json({ error: "Unknown role." }); return; }
  const userId = String(req.params.userId);
  const stationId = String(body.stationId || "").slice(0, 60);
  try {
    const before = await rolesFor(userId);
    const saved = await setRoles(userId, roles, stationId, DEMO_MODE ? DEMO_USER.id : String(getAuth(req).userId || ""));
    await audit(req, "roles.set", "user", userId, { roles: before.roles, stationId: before.stationId }, { roles: saved.roles, stationId: saved.stationId });
    res.json(saved);
  } catch { res.status(503).json({ error: "Roles could not be saved." }); }
});
router.post("/admin/users/:userId/password", async (req, res) => {
  const parsed = ResetManagedUserPasswordBody.strict().safeParse(req.body);
  if (!parsed.success) { accountFailure(res, new AccountError(400, "Enter a password of 8–256 characters or select Generate password.")); return; }
  try { res.json(await accounts.reset(getAuth(req).userId!, String(req.params.userId), parsed.data)); }
  catch (error) { accountFailure(res, error); }
});
// Tablet PIN (four digits) for the Switch department screen. Set, change or remove; the PIN itself is never logged or returned, only whether one is set.
router.put("/admin/users/:userId/pin", async (req, res) => {
  const pin = req.body ? req.body.pin : undefined;
  if (!isValidPin(pin)) { res.status(400).json({ error: "A PIN is exactly four digits." }); return; }
  if (DEMO_MODE) { res.status(400).json({ error: "PINs cannot be saved in the demo. The sample people on the tablet all use 1234." }); return; }
  try {
    const userId = String(req.params.userId);
    await accounts.setPinHash(userId, hashPin(pin));
    await audit(req, "pin.set", "user", userId);
    res.json({ ok: true, hasPin: true });
  } catch (error) { accountFailure(res, error); }
});
router.delete("/admin/users/:userId/pin", async (req, res) => {
  if (DEMO_MODE) { res.status(400).json({ error: "PINs cannot be changed in the demo." }); return; }
  try {
    const userId = String(req.params.userId);
    await accounts.setPinHash(userId, null);
    await audit(req, "pin.remove", "user", userId);
    res.json({ ok: true, hasPin: false });
  } catch (error) { accountFailure(res, error); }
});
export default router;
