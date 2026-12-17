CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;

CREATE TABLE sales.policy_documents (
  org_id text NOT NULL,
  document_id text NOT NULL,
  title text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, document_id)
);

CREATE TABLE sales.policy_passages (
  org_id text NOT NULL,
  document_id text NOT NULL,
  line integer NOT NULL CHECK (line > 0),
  content text NOT NULL,
  embedding public.vector(1024) NOT NULL,
  PRIMARY KEY (org_id, document_id, line),
  FOREIGN KEY (org_id, document_id) REFERENCES sales.policy_documents ON DELETE CASCADE
);

ALTER TABLE sales.policy_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales.policy_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_rows ON sales.policy_documents
USING (org_id = NULLIF(current_setting('app.tenant_id', true), ''))
WITH CHECK (org_id = NULLIF(current_setting('app.tenant_id', true), ''));

ALTER TABLE sales.policy_passages ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales.policy_passages FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_rows ON sales.policy_passages
USING (org_id = NULLIF(current_setting('app.tenant_id', true), ''))
WITH CHECK (org_id = NULLIF(current_setting('app.tenant_id', true), ''));

ALTER TABLE sales.products ADD COLUMN description text;
ALTER TABLE sales.products ADD COLUMN description_embedding public.vector(1024);
SELECT set_config('app.tenant_id', 'demo', true);
UPDATE sales.products SET description = CASE product_id
  WHEN 1 THEN 'Strong adhesive packing tape seals boxes and cartons before shipping.'
  WHEN 2 THEN 'A durable plastic storage bin holds loose stock on warehouse shelves.'
  WHEN 3 THEN 'A roll of adhesive barcode labels identifies packages and inventory for scanning.'
  WHEN 4 THEN 'A removable divider separates small parts into compartments inside a storage bin.'
END WHERE org_id = 'demo' AND product_id BETWEEN 1 AND 4;
SELECT set_config('app.tenant_id', '', true);

CREATE INDEX policy_passages_embedding_hnsw ON sales.policy_passages
USING hnsw (embedding public.vector_cosine_ops);
CREATE INDEX products_description_embedding_hnsw ON sales.products
USING hnsw (description_embedding public.vector_cosine_ops)
WHERE description_embedding IS NOT NULL;

REVOKE TRUNCATE ON sales.policy_documents, sales.policy_passages FROM CURRENT_USER, PUBLIC, stockroom_connector;
GRANT SELECT, INSERT, UPDATE ON sales.policy_documents TO stockroom_connector;
GRANT SELECT, INSERT, DELETE ON sales.policy_passages TO stockroom_connector;
