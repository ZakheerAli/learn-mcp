import { readFile } from "node:fs/promises";
import { Client } from "pg";
import { MODEL, readEmbeddings, vectorParameter } from "../src/embeddings.ts";
import { embedRules, replaceDocument } from "../src/retrieval.ts";
import { seedDemo } from "./demo-data.mjs";

export const title = "Sales Policy";
export const rules = tier => readFile(new URL("../policies/" + tier + ".txt", import.meta.url), "utf8");

export function liveEmbedder() {
  const { WORKERS_AI_ACCOUNT_ID: account, WORKERS_AI_API_TOKEN: token } = process.env;
  if (!account || !token) throw new Error("Set WORKERS_AI_ACCOUNT_ID and WORKERS_AI_API_TOKEN.");
  const url = "https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(account) + "/ai/run/" + MODEL;
  return async texts => {
    const response = await fetch(url, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ text: texts }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error("Workers AI request failed (HTTP " + response.status + ")");
    return readEmbeddings((await response.json()).result, texts.length);
  };
}

export const liveFixtures = () => [
  { tier: "shared", org: process.env.SHARED_ORG_ID, url: process.env.SHARED_DATABASE_URL },
  { tier: "enterprise", org: process.env.ENTERPRISE_ORG_ID, url: process.env.ENTERPRISE_DATABASE_URL },
].map(fixture => {
  if (!fixture.org || !fixture.url) throw new Error("Set company IDs and database URLs for both demo companies.");
  return fixture;
});

export async function withDatabase(url, run) {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
  try {
    await client.connect();
    return await run(client);
  } finally {
    await client.end();
  }
}

export async function withTenant(db, org, run) {
  await db.query("BEGIN");
  try {
    await db.query("SELECT set_config('app.tenant_id', $1, true)", [org]);
    const result = await run(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}

export async function seedFixture(fixture, embed) {
  const passages = await embedRules(await rules(fixture.tier), embed);
  await withDatabase(fixture.url, async client => {
    await seedDemo(client, fixture.org);
    await withTenant(client, fixture.org, async db => {
      const { rows: products } = await db.query(
        "SELECT product_id, description FROM sales.products WHERE org_id = $1 AND description IS NOT NULL ORDER BY product_id",
        [fixture.org],
      );
      const embeddings = await embed(products.map(product => product.description));
      await replaceDocument(db, fixture.org, title, passages);
      for (const [index, product] of products.entries()) {
        await db.query(
          "UPDATE sales.products SET description_embedding = $3::public.vector WHERE org_id = $1 AND product_id = $2",
          [fixture.org, product.product_id, vectorParameter(embeddings[index])],
        );
      }
    });
  });
}
