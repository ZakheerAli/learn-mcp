-- Neon's bootstrap login can administer the database. Use a separate role
-- for normal schema ownership and data migrations.
CREATE ROLE stockroom_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
GRANT stockroom_owner TO CURRENT_USER;
DO $$
BEGIN
  EXECUTE format('GRANT CREATE ON DATABASE %I TO stockroom_owner', current_database());
END $$;

ALTER SCHEMA sales OWNER TO stockroom_owner;
ALTER SCHEMA staging OWNER TO stockroom_owner;
ALTER TABLE sales.customers OWNER TO stockroom_owner;
ALTER TABLE sales.categories OWNER TO stockroom_owner;
ALTER TABLE sales.products OWNER TO stockroom_owner;
ALTER TABLE sales.orders OWNER TO stockroom_owner;
ALTER TABLE sales.order_items OWNER TO stockroom_owner;
ALTER TABLE staging.flat_sales OWNER TO stockroom_owner;
ALTER TABLE staging.atomic_sales OWNER TO stockroom_owner;
ALTER VIEW sales.report_lines OWNER TO stockroom_owner;
ALTER VIEW staging.report_lines OWNER TO stockroom_owner;

-- The migration runner uses this journal for both existing and fresh branches.
CREATE TABLE IF NOT EXISTS public.step05_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT, INSERT ON public.step05_migrations TO stockroom_owner;
SET LOCAL ROLE stockroom_owner;
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA sales, staging FROM stockroom_owner;
RESET ROLE;

DO $$
BEGIN
  EXECUTE format('REVOKE CREATE ON DATABASE %I FROM stockroom_owner', current_database());
END $$;
