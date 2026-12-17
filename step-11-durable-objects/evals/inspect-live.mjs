import { liveEmbedder, liveFixtures, withDatabase, withTenant } from "../db/retrieval-fixtures.mjs";
import { vectorParameter } from "../src/embeddings.ts";
import { searchProducts } from "../src/retrieval.ts";

const questions = [
  "I need to keep vaccines cold during a short warehouse transfer.",
  "Which item seals a cardboard shipping carton?",
  "Find a strip of stickers for scanning inventory at the warehouse.",
];
const embeddings = await liveEmbedder()(questions);
for (const { url, tier, org } of liveFixtures()) {
  await withDatabase(url, db => withTenant(db, org, async scoped => {
    const explain = await scoped.query(`
      EXPLAIN (FORMAT JSON)
      SELECT document_id, line FROM sales.policy_passages
      WHERE org_id = $1 ORDER BY embedding <=> $2::public.vector LIMIT 3
    `, [org, vectorParameter(embeddings[0])]);
    const plan = explain.rows[0]["QUERY PLAN"][0].Plan;
    const nodes = node => [node["Node Type"] + (node["Index Name"] ? " " + node["Index Name"] : ""),
      ...(node.Plans ?? []).flatMap(nodes)];
    console.log(tier + " policy query: " + nodes(plan).join(" → "));
    for (let index = 0; index < questions.length; index++) {
      const products = await searchProducts(scoped, org, embeddings[index]);
      console.log(tier + " product query " + (index + 1) + ": " + (products[0]?.product_name ?? "abstained"));
    }
  }));
}
