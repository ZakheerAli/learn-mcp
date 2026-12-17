import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { seedDemo } from "../db/demo-data.mjs";
import { listOrders, orderQueries, summaryQueries } from "../src/order-queries.ts";

const relations = [
  "sales.customers", "sales.categories", "sales.products", "sales.orders",
  "sales.order_items", "sales.company_settings", "staging.flat_sales", "staging.atomic_sales",
  "sales.policy_documents", "sales.policy_passages", "sales.company_playbooks",
];

test("forced RLS, explicit filters, paging, and atomic writes keep companies separate", async () => {
  const pg = new PGlite({ extensions: { vector } });
  try {
    const dir = new URL("../db/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(file => file.endsWith(".sql")).sort()) await pg.exec(await readFile(new URL(file, dir), "utf8"));
    await seedDemo(pg, "fixture-a");
    await seedDemo(pg, "fixture-b");
    await pg.query("INSERT INTO sales.company_settings VALUES ($1, $2, 1, 100), ($3, $4, 4, 500)", ["fixture-a", "USD", "fixture-b", "GBP"]);
    await pg.query("UPDATE sales.customers SET customer_name = 'NEIGHBOR ONLY' WHERE org_id = 'fixture-b'");
    const manifest = await pg.query(`
      SELECT n.nspname || '.' || c.relname AS name, relrowsecurity, relforcerowsecurity
      FROM pg_class c JOIN pg_namespace n ON c.relnamespace = n.oid
      WHERE n.nspname IN ('sales', 'staging') AND c.relkind = 'r'
    `);
    assert.deepEqual(manifest.rows.map(row => row.name).sort(), [...relations].sort());
    assert.ok(manifest.rows.every(row => row.relrowsecurity && row.relforcerowsecurity));
    const policy = await pg.query("SELECT tablename, qual, with_check FROM pg_policies WHERE schemaname IN ('sales','staging')");
    assert.equal(policy.rows.length, relations.length);
    assert.ok(policy.rows.every(row => row.qual === row.with_check && row.qual.includes("app.tenant_id")));
    const roles = await pg.query("SELECT rolbypassrls, rolsuper, rolcreaterole FROM pg_roles WHERE rolname = 'stockroom_connector'");
    assert.deepEqual(roles.rows[0], { rolbypassrls: false, rolsuper: false, rolcreaterole: false });

    // The privileged fixture session bypasses RLS, so this check exercises the explicit SQL filters.
    const scopedSummaries = await pg.query(summaryQueries.customer, ["fixture-a", null, null, 20]);
    assert.ok(scopedSummaries.rows.every(row => row.customer_name !== "NEIGHBOR ONLY"));
    assert.equal((await pg.query(listOrders, ["fixture-a", null, null, null, null, null, null, 100])).rows.length, 36);
    for (const sql of [listOrders, ...Object.values(summaryQueries), orderQueries.customer, orderQueries.products, orderQueries.existing, orderQueries.insert]) {
      assert.match(sql, /WHERE\s+(?:\w+\.)?org_id\s*=\s*\$1/i);
    }

    await pg.exec("SET ROLE stockroom_connector");
    assert.equal((await pg.query("SELECT * FROM sales.company_settings")).rows.length, 0);
    assert.equal((await pg.query("SELECT * FROM sales.orders")).rows.length, 0);
    for (const relation of relations.filter(rel => rel.startsWith("sales."))) {
      assert.equal((await pg.query("SELECT has_table_privilege(current_user, $1, 'TRUNCATE') AS allowed", [relation])).rows[0].allowed, false);
    }
    await assert.rejects(pg.query("SELECT * FROM staging.flat_sales"), { code: "42501" });
    const enter = async company => {
      await pg.exec("BEGIN");
      await pg.query("SELECT set_config('app.tenant_id', $1, true)", [company]);
    };
    await enter("fixture-a");
    for (const relation of relations.filter(rel => rel.startsWith("sales.") && !rel.startsWith("sales.policy_") && rel !== "sales.company_playbooks")) {
      const { rows } = await pg.query(`SELECT DISTINCT org_id FROM ${relation}`);
      assert.deepEqual(rows.map(row => row.org_id), ["fixture-a"]);
      assert.equal((await pg.query(`SELECT * FROM ${relation} WHERE org_id = $1`, ["fixture-b"])).rows.length, 0);
    }
    const page = (await pg.query(listOrders, ["fixture-a", null, null, null, null, null, null, 3])).rows;
    const last = page.at(-1);
    const next = await pg.query(listOrders, ["fixture-a", null, null, null, null, last.sold_on, last.order_id, 3]);
    assert.equal(next.rows.length, 3);
    assert.ok(next.rows.every(row => !page.some(prior => prior.order_id === row.order_id)));
    await pg.exec("COMMIT");
    assert.equal((await pg.query("SELECT * FROM sales.orders")).rows.length, 0);

    await enter("fixture-a");
    await assert.rejects(pg.query("INSERT INTO sales.orders (org_id, order_id, customer_id, sold_on) VALUES ('fixture-b', 999, 1, '2025-12-30')"), { code: "42501" });
    await pg.exec("ROLLBACK");
    await enter("fixture-a");
    const { rows: [{ order_id }] } = await pg.query(orderQueries.insert, ["fixture-a", 1, "2025-12-30", null, null]);
    await assert.rejects(pg.query(orderQueries.items, ["fixture-a", order_id, [1], [99999], [1], ["10.00"]]), { code: "23503" });
    await pg.exec("ROLLBACK");
    await enter("fixture-a");
    assert.equal((await pg.query("SELECT count(*)::int AS count FROM sales.orders")).rows[0].count, 36);
    await pg.exec("COMMIT");

    // Verify the regression checks on temporary mutations of the disposable database.
    await pg.exec("RESET ROLE");
    const withoutCompanyFilter = summaryQueries.customer.replace("o.org_id = $1", "$1::text IS NOT NULL");
    const unscoped = await pg.query(withoutCompanyFilter, ["fixture-a", null, null, 20]);
    assert.ok(unscoped.rows.some(row => row.customer_name === "NEIGHBOR ONLY"));
    await pg.exec("BEGIN");
    await pg.exec("ALTER POLICY tenant_rows ON sales.orders WITH CHECK (true)");
    await pg.exec("SET LOCAL ROLE stockroom_connector");
    await pg.query("SELECT set_config('app.tenant_id', $1, true)", ["fixture-a"]);
    const unsafe = await pg.query("INSERT INTO sales.orders (org_id, order_id, customer_id, sold_on) VALUES ('fixture-b', 999, 1, '2025-12-30')");
    assert.equal(unsafe.affectedRows, 1);
    const stillHidden = await pg.query(withoutCompanyFilter, ["fixture-a", null, null, 20]);
    assert.ok(stillHidden.rows.every(row => row.customer_name !== "NEIGHBOR ONLY"));
    await pg.exec("ROLLBACK");
  } finally {
    await pg.close();
  }
});
