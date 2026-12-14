import { Client } from "pg";
import { seedDemo } from "./demo-data.mjs";

const [company] = process.argv.slice(2);
if (!company || !/^personal-[a-zA-Z0-9_-]{1,150}$/.test(company) || !process.env.DATABASE_URL) {
  throw new Error("Provide a personal company ID and the migration owner's DATABASE_URL.");
}
const client = new Client({ connectionString: process.env.DATABASE_URL });
client.on("error", error => console.error("Seed database connection failed:", error.code));
try {
  await client.connect();
  console.log(await seedDemo(client, company) ? "Seeded sample sales." : "The company already has orders.");
} finally {
  await client.end();
}
