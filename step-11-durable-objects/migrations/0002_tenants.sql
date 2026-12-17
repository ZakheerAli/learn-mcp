CREATE TABLE tenants (
  org_id TEXT PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
  tier TEXT NOT NULL,
  binding TEXT NOT NULL,
  closed_at TEXT,
  CHECK ((tier = 'shared' AND binding = 'HYPERDRIVE_SHARED')
      OR (tier = 'enterprise' AND binding = 'HYPERDRIVE_ENTERPRISE'))
);

INSERT INTO tenants (org_id, tier, binding)
SELECT id, 'shared', 'HYPERDRIVE_SHARED' FROM organization;

CREATE UNIQUE INDEX member_company_user ON member (organizationId, userId);
