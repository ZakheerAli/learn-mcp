const tables = [
  ["staging.flat_sales", "order_id, source_line, sold_on, customer_id, customer_name, email, city, products"],
  ["staging.atomic_sales", "order_id, line_no, sold_on, customer_id, customer_name, email, city, product_id, product_name, category, quantity, unit_price"],
  ["sales.customers", "customer_id, customer_name, email, city"],
  ["sales.categories", "category_id, category_name"],
  ["sales.products", "product_id, category_id, product_name, catalog_price"],
  ["sales.orders", "order_id, customer_id, sold_on"],
  ["sales.order_items", "order_id, line_no, product_id, quantity, unit_price"],
];

export async function seedDemo(client, orgId) {
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1), 501005)", [orgId]);
    const { rows } = await client.query("SELECT 1 FROM staging.flat_sales WHERE org_id = $1 LIMIT 1", [orgId]);
    if (rows.length) {
      await client.query("COMMIT");
      return false;
    }
    for (const [table, columns] of tables) {
      await client.query(`INSERT INTO ${table} (org_id, ${columns}) SELECT $1, ${columns} FROM ${table} WHERE org_id = 'demo'`, [orgId]);
    }
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
