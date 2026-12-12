// scripts/backup.js
// Run: node scripts/backup.js
// Dumps all Replit DB keys to backups/backup-<timestamp>.json

import Database from "@replit/database";
import { writeFileSync, mkdirSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const db = new Database();

async function main() {
  const allKeysRaw = await db.list("");
  const allKeys = Array.isArray(allKeysRaw) ? allKeysRaw : Object.keys(allKeysRaw ?? {});
  console.log(`Found ${allKeys.length} keys`);

  const dump = {};
  for (const key of allKeys) {
    dump[key] = await db.get(key);
  }

  const backupDir = join(__dirname, "../backups");
  if (!existsSync(backupDir)) mkdirSync(backupDir, { recursive: true });

  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const outPath = join(backupDir, `backup-${ts}.json`);
  writeFileSync(outPath, JSON.stringify(dump, null, 2));
  console.log(`Backup written: ${outPath}`);
  console.log(`Total keys: ${allKeys.length}`);
}

main().catch(console.error);
