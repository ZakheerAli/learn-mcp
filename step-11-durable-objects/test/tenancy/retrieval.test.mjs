import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { readEmbeddings } from "../../src/embeddings.ts";
import { embedRules, policySearch, replaceDocument, searchPolicy, splitRules } from "../../src/retrieval.ts";
import { rules, title, withTenant } from "../../db/retrieval-fixtures.mjs";
import { measure } from "../../evals/evaluate.mjs";
import { testEmbedder } from "./test-embedder.mjs";

test("rules keep source line numbers and invalid embeddings are rejected", () => {
  assert.deepEqual(splitRules("1. First\n\n2. Second"), [
    { line: 1, content: "First" }, { line: 3, content: "Second" },
  ]);
  assert.throws(() => splitRules("Unnumbered"));
  assert.throws(() => readEmbeddings({ data: [[1, 2]] }, 1));
  assert.throws(() => readEmbeddings({ data: [Array(1024).fill(0)] }, 1));
});

test("pgvector retrieval passes the fixed eval and filters the other company even without WHERE", async () => {
  const db = new PGlite({ extensions: { vector } });
  try {
    const dir = new URL("../../db/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(file, dir), "utf8"));
    }
    for (const tier of ["shared", "enterprise"]) {
      const passages = await embedRules(await rules(tier), testEmbedder);
      await withTenant(db, tier, scoped => replaceDocument(scoped, tier, title, passages));
    }

    await db.exec("SET ROLE stockroom_connector");
    assert.equal((await db.query("SELECT content FROM sales.policy_passages")).rows.length, 0);

    await measure(async (tier, question, threshold) => {
      const [embedding] = await testEmbedder([question]);
      return withTenant(db, tier, scoped => searchPolicy(scoped, tier, embedding, threshold));
    });

    const [embedding] = await testEmbedder(["What discount can I give a new buyer?"]);
    await withTenant(db, "enterprise", async scoped => {
      const { rows } = await scoped.query(
        policySearch.replace("WHERE p.org_id = $1", "WHERE $1::text IS NOT NULL"),
        ["shared", JSON.stringify(embedding)],
      );
      assert.match(rows[0].content, /up to 5%/);
      assert(rows.every(row => !row.content.includes("10%")));
      assert.equal((await searchPolicy(scoped, "shared", embedding)).abstained, true);
    });

    await assert.rejects(withTenant(db, "shared", scoped =>
      scoped.query("INSERT INTO sales.policy_documents (org_id, document_id, title) VALUES ($1, $2, $3)",
        ["enterprise", "wrong-company", "Wrong company"])), { code: "42501" });

    const replacement = await embedRules("1. A discount requires manager approval.", testEmbedder);
    await withTenant(db, "shared", scoped => replaceDocument(scoped, "shared", title, replacement));
    assert.equal((await withTenant(db, "shared", scoped =>
      scoped.query("SELECT line FROM sales.policy_passages"))).rows.length, 1);
    assert.equal((await withTenant(db, "enterprise", scoped =>
      scoped.query("SELECT line FROM sales.policy_passages"))).rows.length, 5);
  } finally {
    await db.close();
  }
});
