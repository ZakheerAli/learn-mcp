import { readdir, readFile } from "node:fs/promises";
import { Client } from "pg";

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before running migrations.");
const directory = new URL("./migrations/", import.meta.url);
const migrations = (await readdir(directory)).filter(name => /^\d{4}_[a-z_]+\.sql$/.test(name)).sort();
const client = new Client({ connectionString: process.env.DATABASE_URL });
client.on("error", error => console.error("Migration database connection failed:", error.code));

try {
  await client.connect();
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(501005)");
    const journal = await client.query("SELECT to_regclass('public.step05_migrations') AS name");
    if (!journal.rows[0].name) {
      await client.query("CREATE TABLE public.step05_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    }
    const { rows } = await client.query("SELECT name FROM public.step05_migrations");
    const applied = new Set(rows.map(row => row.name));
    for (const name of migrations) {
      if (applied.has(name)) continue;
      await client.query(await readFile(new URL(name, directory), "utf8"));
      await client.query("INSERT INTO public.step05_migrations(name) VALUES ($1)", [name]);
      console.log("Applied", name);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
} finally {
  await client.end();
}
