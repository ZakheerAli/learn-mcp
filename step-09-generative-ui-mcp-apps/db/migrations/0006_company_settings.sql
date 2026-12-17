CREATE TABLE sales.company_settings (
  org_id text PRIMARY KEY,
  currency text NOT NULL CHECK (currency IN ('PKR','USD','EUR','GBP')),
  fiscal_start_month integer NOT NULL CHECK (fiscal_start_month BETWEEN 1 AND 12),
  sales_threshold numeric(14,2) NOT NULL CHECK (sales_threshold >= 0)
);
ALTER TABLE sales.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales.company_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_rows ON sales.company_settings
USING (org_id = NULLIF(current_setting('app.tenant_id', true), ''))
WITH CHECK (org_id = NULLIF(current_setting('app.tenant_id', true), ''));
ALTER TABLE sales.company_settings OWNER TO stockroom_owner;
SET LOCAL ROLE stockroom_owner;
REVOKE TRUNCATE ON sales.company_settings FROM stockroom_owner, PUBLIC, stockroom_connector;
GRANT SELECT, INSERT, UPDATE ON sales.company_settings TO stockroom_connector;
RESET ROLE;
