CREATE ROLE stockroom_connector NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;

ALTER TABLE sales.orders ADD COLUMN request_id uuid;
ALTER TABLE sales.orders ADD CONSTRAINT order_request_unique UNIQUE (org_id, request_id);
ALTER TABLE sales.orders ADD COLUMN request_signature text;

DO $$
DECLARE
  relation regclass;
BEGIN
  FOREACH relation IN ARRAY ARRAY[
    'sales.customers'::regclass, 'sales.categories'::regclass, 'sales.products'::regclass,
    'sales.orders'::regclass, 'sales.order_items'::regclass,
    'staging.flat_sales'::regclass, 'staging.atomic_sales'::regclass
  ] LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', relation);
    EXECUTE format(
      'CREATE POLICY tenant_rows ON %s USING (org_id = NULLIF(current_setting(''app.tenant_id'', true), '''')) WITH CHECK (org_id = NULLIF(current_setting(''app.tenant_id'', true), ''''))',
      relation
    );
    EXECUTE format('REVOKE TRUNCATE ON TABLE %s FROM PUBLIC, stockroom_connector, CURRENT_USER', relation);
  END LOOP;
END $$;

ALTER VIEW sales.report_lines SET (security_invoker = true);
ALTER VIEW staging.report_lines SET (security_invoker = true);
REVOKE ALL ON SCHEMA staging FROM PUBLIC, stockroom_connector;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA sales TO stockroom_connector;
GRANT SELECT ON sales.customers, sales.categories, sales.products, sales.orders, sales.order_items TO stockroom_connector;
GRANT INSERT ON sales.orders, sales.order_items TO stockroom_connector;
