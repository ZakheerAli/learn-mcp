CREATE TABLE sales.company_playbooks (
  org_id text PRIMARY KEY,
  sales_target numeric(14,2) NOT NULL CHECK (sales_target >= 0),
  product_terms text NOT NULL CHECK (char_length(product_terms) BETWEEN 1 AND 1000),
  sign_off_steps text NOT NULL CHECK (char_length(sign_off_steps) BETWEEN 1 AND 1000)
);

ALTER TABLE sales.company_playbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales.company_playbooks FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_rows ON sales.company_playbooks
USING (org_id = NULLIF(current_setting('app.tenant_id', true), ''))
WITH CHECK (org_id = NULLIF(current_setting('app.tenant_id', true), ''));

REVOKE TRUNCATE ON sales.company_playbooks FROM CURRENT_USER, PUBLIC, stockroom_connector;
GRANT SELECT, INSERT, UPDATE ON sales.company_playbooks TO stockroom_connector;
