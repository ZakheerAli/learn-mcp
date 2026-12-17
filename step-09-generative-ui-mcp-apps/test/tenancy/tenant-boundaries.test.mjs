import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { isCompanyAdmin, tenantFromClaims, tenantKey } from "../../src/tenant.ts";

test("membership is checked on every request and settings cache keys cannot collide", async () => {
  const sql = new DatabaseSync(":memory:");
  try {
    for (const file of ["0001_auth.sql", "0002_tenants.sql"]) {
      sql.exec(readFileSync(new URL("../../migrations/" + file, import.meta.url), "utf8"));
    }
    sql.exec(`
      INSERT INTO user(id, name, email, emailVerified, createdAt, updatedAt)
        VALUES ('alice', 'Alice', 'alice@example.com', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
      INSERT INTO organization(id, name, slug, createdAt) VALUES
        ('shared', 'Shared', 'shared', CURRENT_TIMESTAMP),
        ('dedicated', 'Dedicated', 'dedicated', CURRENT_TIMESTAMP);
      INSERT INTO tenants(org_id, tier, binding) VALUES
        ('shared', 'shared', 'HYPERDRIVE_SHARED'),
        ('dedicated', 'enterprise', 'HYPERDRIVE_ENTERPRISE');
      INSERT INTO member(id, organizationId, userId, role, createdAt)
        VALUES ('m1', 'shared', 'alice', 'admin', CURRENT_TIMESTAMP),
        ('m2', 'dedicated', 'alice', 'member', CURRENT_TIMESTAMP);
    `);
    const db = { prepare: query => ({ bind: (...values) => ({
      first: async () => sql.prepare(query).get(...values) ?? null,
    }) }) };
    const shared = { sub: "alice", stockroom_company_id: "shared" };
    const dedicated = { ...shared, stockroom_company_id: "dedicated" };
    const a = await tenantFromClaims(db, shared);
    const b = await tenantFromClaims(db, dedicated);
    assert.equal(a.binding, "HYPERDRIVE_SHARED");
    assert.equal(b.binding, "HYPERDRIVE_ENTERPRISE");
    assert.equal(await tenantFromClaims(db, { ...dedicated, sub: "another-user" }), null);
    assert.equal(await tenantFromClaims(db, { sub: "alice" }), null);
    assert(isCompanyAdmin(a.role));
    assert(!isCompanyAdmin(b.role));
    sql.exec("UPDATE member SET role = 'member' WHERE id = 'm1'");
    assert(!isCompanyAdmin((await tenantFromClaims(db, shared)).role));
    sql.exec("DELETE FROM member WHERE id = 'm1'");
    assert.equal(await tenantFromClaims(db, shared), null);
    assert.notEqual(tenantKey(a, "settings"), tenantKey(b, "settings"));
    assert.notEqual(tenantKey({ orgId: "a:b" }, "c"), tenantKey({ orgId: "a" }, "b:c"));
    assert.throws(() => sql.exec("UPDATE tenants SET binding = 'HYPERDRIVE_SHARED' WHERE org_id = 'dedicated'"));
    sql.exec("UPDATE tenants SET closed_at = CURRENT_TIMESTAMP WHERE org_id = 'dedicated'");
    assert.equal(await tenantFromClaims(db, dedicated), null);
  } finally {
    sql.close();
  }
});
