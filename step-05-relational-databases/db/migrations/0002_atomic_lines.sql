-- First normal form: expand each bundled product to its own scalar order line.
CREATE TABLE staging.atomic_sales AS
SELECT source.org_id, source.order_id,
       row_number() OVER (
         PARTITION BY source.org_id, source.order_id ORDER BY source.source_line, item.position
       )::integer AS line_no,
       source.sold_on, source.customer_id, source.customer_name, source.email, source.city,
       (item.product->>'product_id')::integer AS product_id,
       item.product->>'product_name' AS product_name,
       item.product->>'category' AS category,
       (item.product->>'quantity')::integer AS quantity,
       (item.product->>'unit_price')::numeric(12,2) AS unit_price
FROM staging.flat_sales source
CROSS JOIN LATERAL jsonb_array_elements(source.products) WITH ORDINALITY AS item(product, position);
ALTER TABLE staging.atomic_sales ADD PRIMARY KEY (org_id, order_id, line_no);
