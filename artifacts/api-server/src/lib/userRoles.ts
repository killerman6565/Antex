import { query } from "./pg";
import { isRole, permsForRoles } from "./permissionMap";

// The roles the team has given a person, kept in our own table (Clerk keeps only admin or standard).
export type UserRoleRow = { clerkUserId: string; roles: string[]; stationId: string };

export async function rolesFor(userId: string): Promise<UserRoleRow> {
  if (!process.env.DATABASE_URL) return { clerkUserId: userId, roles: [], stationId: "" };
  const rows = await query<{ roles: string[]; station_id: string }>("SELECT roles, station_id FROM user_roles WHERE clerk_user_id = $1", [userId]);
  return { clerkUserId: userId, roles: rows[0]?.roles || [], stationId: rows[0]?.station_id || "" };
}

export async function permsFor(userId: string, isAdmin: boolean): Promise<string[]> {
  if (isAdmin) return ["*"];
  return permsForRoles((await rolesFor(userId)).roles);
}

export async function allUserRoles(): Promise<UserRoleRow[]> {
  if (!process.env.DATABASE_URL) return [];
  const rows = await query<{ clerk_user_id: string; roles: string[]; station_id: string }>("SELECT clerk_user_id, roles, station_id FROM user_roles ORDER BY clerk_user_id");
  return rows.map((r) => ({ clerkUserId: r.clerk_user_id, roles: r.roles, stationId: r.station_id }));
}

export async function setRoles(userId: string, roles: string[], stationId: string, by: string): Promise<UserRoleRow> {
  const clean = Array.from(new Set(roles.filter(isRole)));
  await query(
    "INSERT INTO user_roles (clerk_user_id, roles, station_id, updated_by, updated_at) VALUES ($1,$2,$3,$4, now()) ON CONFLICT (clerk_user_id) DO UPDATE SET roles = EXCLUDED.roles, station_id = EXCLUDED.station_id, updated_by = EXCLUDED.updated_by, updated_at = now()",
    [userId, clean, stationId, by],
  );
  return { clerkUserId: userId, roles: clean, stationId };
}
