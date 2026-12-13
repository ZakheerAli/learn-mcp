export const listOrders = `
SELECT o.order_id, o.customer_id, o.sold_on::text AS sold_on, totals.revenue, totals.lines
FROM sales.orders o
CROSS JOIN LATERAL (
  SELECT COALESCE(SUM(i.quantity * i.unit_price), 0)::text AS revenue, COUNT(*)::int AS lines
  FROM sales.order_items i WHERE i.org_id = $1 AND i.order_id = o.order_id
) totals
WHERE o.org_id = $1
  AND ($2::date IS NULL OR o.sold_on >= $2)
  AND ($3::date IS NULL OR o.sold_on <= $3)
  AND ($4::int IS NULL OR o.customer_id = $4)
  AND ($5::int IS NULL OR EXISTS (
    SELECT 1 FROM sales.order_items p WHERE p.org_id = $1 AND p.order_id = o.order_id AND p.product_id = $5
  ))
  AND ($6::date IS NULL OR (o.sold_on, o.order_id) < ($6::date, $7::int))
ORDER BY o.sold_on DESC, o.order_id DESC
LIMIT $8
`;

const salesLines = `
FROM sales.orders o
JOIN sales.order_items i USING (org_id, order_id)
JOIN sales.products p USING (org_id, product_id)
JOIN sales.customers c USING (org_id, customer_id)
WHERE o.org_id = $1 AND ($2::date IS NULL OR o.sold_on >= $2)
  AND ($3::date IS NULL OR o.sold_on <= $3)
`;
const metrics = "COUNT(DISTINCT o.order_id)::int AS orders, SUM(i.quantity)::int AS units, SUM(i.quantity * i.unit_price)::text AS revenue";
export const summaryQueries = {
  month: `SELECT to_char(o.sold_on, 'YYYY-MM') AS month, ${metrics} ${salesLines} GROUP BY month ORDER BY month DESC LIMIT $4`,
  product: `SELECT p.product_id, p.product_name, ${metrics} ${salesLines} GROUP BY p.product_id, p.product_name ORDER BY SUM(i.quantity * i.unit_price) DESC, p.product_id LIMIT $4`,
  customer: `SELECT c.customer_id, c.customer_name, ${metrics} ${salesLines} GROUP BY c.customer_id, c.customer_name ORDER BY SUM(i.quantity * i.unit_price) DESC, c.customer_id LIMIT $4`,
};

export const orderQueries = {
  lock: "SELECT pg_advisory_xact_lock(hashtext($1), 600006)",
  existing: "SELECT order_id, request_signature FROM sales.orders WHERE org_id = $1 AND request_id = $2",
  customer: "SELECT customer_id FROM sales.customers WHERE org_id = $1 AND customer_id = $2",
  products: "SELECT product_id, catalog_price::text FROM sales.products WHERE org_id = $1 AND product_id = ANY($2::int[])",
  insert: `INSERT INTO sales.orders (org_id, order_id, customer_id, sold_on, request_id, request_signature)
    SELECT $1, COALESCE(MAX(order_id), 0) + 1, $2, $3, $4, $5
    FROM sales.orders WHERE org_id = $1 RETURNING order_id`,
  items: `INSERT INTO sales.order_items (org_id, order_id, line_no, product_id, quantity, unit_price)
    SELECT $1, $2, line_no, product_id, quantity, unit_price
    FROM unnest($3::int[], $4::int[], $5::int[], $6::numeric[]) AS items(line_no, product_id, quantity, unit_price)`,
};
