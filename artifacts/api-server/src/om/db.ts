import { drizzle } from "drizzle-orm/node-postgres";
import { getPool } from "../lib/pg";
import type { Pool } from "pg";
import * as schema from "./schema";

const pool = getPool();
export const db = drizzle(pool, { schema });
