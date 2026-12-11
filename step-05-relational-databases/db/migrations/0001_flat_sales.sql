CREATE SCHEMA staging;
CREATE TABLE staging.flat_sales (
  org_id text NOT NULL,
  order_id integer NOT NULL,
  source_line integer NOT NULL,
  sold_on date NOT NULL,
  customer_id integer NOT NULL,
  customer_name text NOT NULL,
  email text NOT NULL,
  city text NOT NULL,
  products jsonb NOT NULL CHECK (jsonb_typeof(products) = 'array'),
  PRIMARY KEY (org_id, order_id, source_line)
);

-- Import-shaped rows for the 2025 sales year. Three rows contain product bundles.
INSERT INTO staging.flat_sales
SELECT 'demo', i, 1, date '2025-01-06' + (i - 1) * 10,
       1 + (i - 1) % 4,
       (ARRAY['Amina Traders','Bridge Supply','Cedar Retail','Delta Depot'])[1 + (i - 1) % 4],
       ('buyer' || (1 + (i - 1) % 4) || '@example.com'),
       CASE WHEN i = 1 THEN 'Lahore'
            ELSE (ARRAY['Karachi','Islamabad','Multan','Peshawar'])[1 + (i - 1) % 4] END,
       jsonb_build_array(jsonb_build_object(
         'product_id', 1 + (i - 1) % 3,
         'product_name', (ARRAY['Packing tape','Storage bin','Label roll'])[1 + (i - 1) % 3],
         'category', (ARRAY['Packing','Storage','Packing'])[1 + (i - 1) % 3],
         'quantity', 2 + i % 5,
         'unit_price', (ARRAY[220,850,130])[1 + (i - 1) % 3] + CASE WHEN i > 18 THEN 20 ELSE 0 END
       )) || CASE WHEN i IN (4,16,28) THEN
         jsonb_build_array(jsonb_build_object(
           'product_id', 4, 'product_name', 'Bin divider', 'category', 'Storage',
           'quantity', 2, 'unit_price', 95
         )) ELSE '[]'::jsonb END
FROM generate_series(1, 36) AS g(i);
