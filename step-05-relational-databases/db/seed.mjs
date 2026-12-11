import { Client } from "pg";
import { seedDemo } from "./demo-data.mjs";

const [orgId] = process.argv.slice(2);
if (!orgId || !/^personal-[a-zA-Z0-9_-]{1,150}$/.test(orgId) || !process.env.DATABASE_URL) {
  throw new Error("Set DATABASE_URL and pass the personal company ID from Step 5 D1.");
}
const client = new Client({ connectionString: process.env.DATABASE_URL });
client.on("error", error => console.error("Seed database connection failed:", error.code));
try {
  await client.connect();
  console.log(await seedDemo(client, orgId) ? "Seeded the company." : "Company already has staging rows. Skipped.");
} finally {
  await client.end();
}
