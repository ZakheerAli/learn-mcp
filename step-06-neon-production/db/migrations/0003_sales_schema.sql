-- Second normal form: move order headers and product attributes off the composite line key.
-- Third normal form: customers and categories have their own keys and attributes.
CREATE SCHEMA sales;
CREATE TABLE sales.customers (
  org_id text NOT NULL, customer_id integer NOT NULL CHECK (customer_id > 0),
  customer_name text NOT NULL, email text NOT NULL, city text NOT NULL,
  PRIMARY KEY (org_id, customer_id), UNIQUE (org_id, email)
);
CREATE TABLE sales.categories (
  org_id text NOT NULL, category_id integer NOT NULL CHECK (category_id > 0), category_name text NOT NULL,
  PRIMARY KEY (org_id, category_id), UNIQUE (org_id, category_name)
);
CREATE TABLE sales.products (
  org_id text NOT NULL, product_id integer NOT NULL CHECK (product_id > 0),
  category_id integer NOT NULL, product_name text NOT NULL,
  catalog_price numeric(12,2) NOT NULL CHECK (catalog_price >= 0),
  PRIMARY KEY (org_id, product_id),
  FOREIGN KEY (org_id, category_id) REFERENCES sales.categories
);
CREATE TABLE sales.orders (
  org_id text NOT NULL, order_id integer NOT NULL CHECK (order_id > 0),
  customer_id integer NOT NULL, sold_on date NOT NULL,
  PRIMARY KEY (org_id, order_id),
  FOREIGN KEY (org_id, customer_id) REFERENCES sales.customers
);
CREATE TABLE sales.order_items (
  org_id text NOT NULL, order_id integer NOT NULL, line_no integer NOT NULL CHECK (line_no > 0),
  product_id integer NOT NULL, quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (org_id, order_id, line_no),
  FOREIGN KEY (org_id, order_id) REFERENCES sales.orders,
  FOREIGN KEY (org_id, product_id) REFERENCES sales.products
);

-- Use the most recent source row for current customer and catalog facts.
INSERT INTO sales.customers
SELECT DISTINCT ON (org_id, customer_id)
  org_id, customer_id, customer_name, email, city
FROM staging.atomic_sales
ORDER BY org_id, customer_id, sold_on DESC, order_id DESC, line_no DESC;
INSERT INTO sales.categories
SELECT org_id, row_number() OVER (PARTITION BY org_id ORDER BY category)::integer, category
FROM (SELECT DISTINCT org_id, category FROM staging.atomic_sales) AS names;
INSERT INTO sales.products
SELECT DISTINCT ON (a.org_id, a.product_id)
  a.org_id, a.product_id, c.category_id, a.product_name, a.unit_price
FROM staging.atomic_sales a
JOIN sales.categories c ON (c.org_id, c.category_name) = (a.org_id, a.category)
ORDER BY a.org_id, a.product_id, a.sold_on DESC, a.order_id DESC, a.line_no DESC;
INSERT INTO sales.orders
SELECT DISTINCT org_id, order_id, customer_id, sold_on FROM staging.atomic_sales;
INSERT INTO sales.order_items
SELECT org_id, order_id, line_no, product_id, quantity, unit_price FROM staging.atomic_sales;

CREATE INDEX orders_org_date ON sales.orders (org_id, sold_on);
CREATE INDEX orders_org_customer ON sales.orders (org_id, customer_id);
CREATE INDEX items_org_product ON sales.order_items (org_id, product_id);

-- Read-only source projection preserves original conflicting values for comparison.
CREATE VIEW staging.report_lines AS
SELECT f.org_id, f.order_id, f.sold_on, f.customer_id, f.customer_name, f.city,
       (p.value->>'product_id')::integer AS product_id,
       p.value->>'product_name' AS product_name, p.value->>'category' AS category,
       (p.value->>'quantity')::integer AS quantity,
       (p.value->>'unit_price')::numeric(12,2) AS unit_price
FROM staging.flat_sales f
CROSS JOIN LATERAL jsonb_array_elements(f.products) AS p(value);

CREATE VIEW sales.report_lines AS
SELECT o.org_id, o.order_id, o.sold_on, c.customer_id, c.customer_name, c.city,
       p.product_id, p.product_name, cat.category_name AS category, i.quantity, i.unit_price
FROM sales.orders o
JOIN sales.order_items i USING (org_id, order_id)
JOIN sales.customers c USING (org_id, customer_id)
JOIN sales.products p USING (org_id, product_id)
JOIN sales.categories cat USING (org_id, category_id);
