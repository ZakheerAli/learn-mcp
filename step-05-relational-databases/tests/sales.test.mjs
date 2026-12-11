import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { cityAnomalies, questions, reportQuery } from "../src/sales-queries.ts";
import { seedDemo } from "../db/demo-data.mjs";

test("Postgres migrations normalize bundled sales and isolate every report by company", async () => {
  const pg = new PGlite();
  try {
    const dir = new URL("../db/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).sort()) await pg.exec(await readFile(new URL(file, dir), "utf8"));
    assert.equal(await seedDemo(pg, "personal-test"), true);
    assert.equal(await seedDemo(pg, "personal-test"), false);
    assert.equal(await seedDemo(pg, "personal-neighbor"), true);

    async function run(question, org, source = "normalized", limit = 10) {
      const query = reportQuery(question, org, limit, source);
      return (await pg.query(query.text, query.values)).rows;
    }

    for (const question of questions) {
      assert.ok((await run(question, "personal-test")).length > 0);
      assert.ok((await run(question, "personal-test", "flat")).length > 0);
    }

    const summary = await run("sales_summary", "personal-test");
    assert.equal(Number(summary[0].orders), 36);
    assert.equal(Number(summary[0].line_items), 39);
    assert.deepEqual(summary, await run("sales_summary", "personal-test", "flat"));
    assert.equal((await run("top_products", "personal-test", "normalized", 1)).length, 1);
    assert.equal(Number((await run("sales_summary", "unseeded"))[0].orders), 0);
    assert.deepEqual((await pg.query(cityAnomalies, ["personal-test"])).rows[0].cities, ["Karachi", "Lahore"]);
    assert.notDeepEqual(await run("revenue_by_city", "personal-test"), await run("revenue_by_city", "personal-test", "flat"));

    await pg.query("UPDATE sales.customers SET city = $1 WHERE org_id = $2 AND customer_id = 1", ["Neighbor City", "personal-neighbor"]);
    assert.equal((await run("revenue_by_city", "personal-test")).some(row => row.city === "Neighbor City"), false);
    await assert.rejects(pg.query("INSERT INTO sales.order_items VALUES ('unseeded', 1, 1, 1, 1, 1)"), { code: "23503" });

    const before = await run("sales_summary", "personal-test");
    await pg.query("UPDATE sales.products SET catalog_price = 1 WHERE org_id = 'personal-test'");
    assert.deepEqual(await run("sales_summary", "personal-test"), before);
  } finally {
    await pg.close();
  }
});
