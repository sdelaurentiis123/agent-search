#!/usr/bin/env node
// Apply supabase/migrations/*.sql to DATABASE_URL, in order. Idempotent
// (the migrations use IF NOT EXISTS). Usage: `npm run db:push`.
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, "..", "supabase", "migrations");

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set. Add it to .env.local first.");
  process.exit(1);
}

let Pg;
try {
  Pg = (await import("pg")).default;
} catch {
  console.error("`pg` is not installed. Run: npm install pg");
  process.exit(1);
}

const pool = new Pg.Pool({ connectionString: url, ssl: url.includes("localhost") ? false : { rejectUnauthorized: false } });
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();

for (const f of files) {
  const sql = readFileSync(join(dir, f), "utf8");
  process.stdout.write(`applying ${f} … `);
  try {
    await pool.query(sql);
    console.log("ok");
  } catch (e) {
    console.log("FAILED");
    console.error(e.message);
    process.exit(1);
  }
}
await pool.end();
console.log("\nDone. Schema is up.");
