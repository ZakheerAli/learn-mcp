SELECT set_config('app.tenant_id', 'demo', true);
INSERT INTO sales.products (org_id, product_id, category_id, product_name, catalog_price, description)
SELECT org_id, 5, category_id, 'Insulated cold-storage tote', 2500.00,
  'An insulated tote with reusable chilled gel packs keeps temperature-sensitive stock and vaccines cold during short transfers.'
FROM sales.categories
WHERE org_id = 'demo' AND category_name = 'Storage';
SELECT set_config('app.tenant_id', '', true);
