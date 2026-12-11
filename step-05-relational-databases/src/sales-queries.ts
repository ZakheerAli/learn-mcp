export const questions = [
  "monthly_revenue", "top_products", "best_customers", "revenue_by_category",
  "revenue_by_city", "monthly_order_count", "average_order_value", "units_by_category",
  "repeat_customers", "sales_summary",
] as const;

export type Question = typeof questions[number];

const reports: Record<Question, string> = {
  monthly_revenue: "SELECT to_char(sold_on, 'YYYY-MM') AS month, SUM(quantity * unit_price)::numeric(14,2) AS revenue FROM lines GROUP BY month ORDER BY month",
  top_products: "SELECT product_id, product_name, SUM(quantity) AS units, SUM(quantity * unit_price)::numeric(14,2) AS revenue FROM lines GROUP BY product_id, product_name ORDER BY revenue DESC, product_id LIMIT $2",
  best_customers: "SELECT customer_id, customer_name, SUM(quantity * unit_price)::numeric(14,2) AS revenue FROM lines GROUP BY customer_id, customer_name ORDER BY revenue DESC, customer_id LIMIT $2",
  revenue_by_category: "SELECT category, SUM(quantity * unit_price)::numeric(14,2) AS revenue FROM lines GROUP BY category ORDER BY revenue DESC, category",
  revenue_by_city: "SELECT city, SUM(quantity * unit_price)::numeric(14,2) AS revenue FROM lines GROUP BY city ORDER BY revenue DESC, city",
  monthly_order_count: "SELECT to_char(sold_on, 'YYYY-MM') AS month, COUNT(DISTINCT order_id) AS orders FROM lines GROUP BY month ORDER BY month",
  average_order_value: "SELECT ROUND(AVG(total), 2) AS average_order_value FROM (SELECT SUM(quantity * unit_price) AS total FROM lines GROUP BY order_id) AS orders",
  units_by_category: "SELECT category, SUM(quantity) AS units FROM lines GROUP BY category ORDER BY units DESC, category",
  repeat_customers: "SELECT customer_id, customer_name, COUNT(DISTINCT order_id) AS orders FROM lines GROUP BY customer_id, customer_name HAVING COUNT(DISTINCT order_id) > 1 ORDER BY orders DESC, customer_id LIMIT $2",
  sales_summary: "SELECT COUNT(DISTINCT order_id) AS orders, COUNT(*) AS line_items, COALESCE(SUM(quantity), 0) AS units, COALESCE(SUM(quantity * unit_price), 0)::numeric(14,2) AS revenue FROM lines",
};

export function reportQuery(question: Question, orgId: string, limit: number, source: "normalized" | "flat") {
  const view = source === "normalized" ? "sales.report_lines" : "staging.report_lines";
  const report = reports[question];
  return {
    text: `WITH lines AS (SELECT * FROM ${view} WHERE org_id = $1) ${report}`,
    values: report.includes("$2") ? [orgId, limit] : [orgId],
  };
}

export const cityAnomalies = `
SELECT customer_id, ARRAY_AGG(DISTINCT city ORDER BY city) AS cities
FROM staging.report_lines
WHERE org_id = $1
GROUP BY customer_id
HAVING COUNT(DISTINCT city) > 1
ORDER BY customer_id
`;

export const schemaDescription = {
  customers: { columns: ["org_id", "customer_id", "customer_name", "email", "city"], key: ["org_id", "customer_id"] },
  categories: { columns: ["org_id", "category_id", "category_name"], key: ["org_id", "category_id"] },
  products: { columns: ["org_id", "product_id", "category_id", "product_name", "catalog_price"], key: ["org_id", "product_id"], references: ["categories (org_id, category_id)"] },
  orders: { columns: ["org_id", "order_id", "customer_id", "sold_on"], key: ["org_id", "order_id"], references: ["customers (org_id, customer_id)"] },
  order_items: { columns: ["org_id", "order_id", "line_no", "product_id", "quantity", "unit_price"], key: ["org_id", "order_id", "line_no"], references: ["orders (org_id, order_id)", "products (org_id, product_id)"] },
};
