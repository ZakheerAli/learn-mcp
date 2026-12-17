export type TenantTier = "shared" | "enterprise";
export type DatabaseBinding = "HYPERDRIVE_SHARED" | "HYPERDRIVE_ENTERPRISE";

export interface TenantContext {
  readonly orgId: string;
  readonly userId: string;
  readonly role: string;
  readonly tier: TenantTier;
  readonly binding: DatabaseBinding;
}

export interface TenantEnvelope<T> {
  orgId: string;
  userId: string;
  requestId: string;
  payload: T;
}

export function tenantKey(ctx: Pick<TenantContext, "orgId">, ...parts: string[]) {
  return ["org", ctx.orgId, ...parts].map(encodeURIComponent).join(":");
}

export function tenantObjectName(ctx: Pick<TenantContext, "orgId">, ...parts: string[]) {
  return tenantKey(ctx, ...parts);
}

export function isCompanyAdmin(role: string) {
  return role.split(",").some(part => part === "owner" || part === "admin");
}

export function resolveTenant(db: D1Database, userId: string, orgId: string) {
  return db.prepare(`
    SELECT m.organizationId AS orgId, m.userId, m.role, t.tier, t.binding
    FROM member m JOIN tenants t ON t.org_id = m.organizationId
    WHERE m.userId = ? AND m.organizationId = ? AND t.closed_at IS NULL
  `).bind(userId, orgId).first<TenantContext>();
}

export async function tenantFromClaims(
  db: D1Database, claims: { sub?: unknown; stockroom_company_id?: unknown },
) {
  if (typeof claims.sub !== "string" || typeof claims.stockroom_company_id !== "string") return null;
  const tenant = await resolveTenant(db, claims.sub, claims.stockroom_company_id);
  return tenant && Object.freeze(tenant);
}

export async function ensurePersonalCompany(db: D1Database, userId: string) {
  const id = `personal-${userId}`;
  await db.batch([
    db.prepare('INSERT INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT(id) DO NOTHING')
      .bind(id, "Personal company", id),
    db.prepare('INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING')
      .bind(id, id, userId, "admin"),
    db.prepare("INSERT INTO tenants (org_id, tier, binding) VALUES (?, 'shared', 'HYPERDRIVE_SHARED') ON CONFLICT(org_id) DO NOTHING")
      .bind(id),
  ]);
}
