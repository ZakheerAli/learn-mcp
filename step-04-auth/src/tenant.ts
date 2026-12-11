export interface Membership {
  organizationId: string;
  userId: string;
  role: string;
}

export function notePrefix(membership: Membership) {
  return `org:${membership.organizationId}:user:${membership.userId}:note:`;
}

export function findMembership(db: D1Database, userId: string, organizationId: string) {
  return db.prepare(
    'SELECT "organizationId", "userId", "role" FROM "member" WHERE "userId" = ? AND "organizationId" = ?',
  ).bind(userId, organizationId).first<Membership>();
}

export function canListCompanyMembers(membership: Membership) {
  return membership.role.split(",").some(role => role === "owner" || role === "admin");
}

export async function ensurePersonalCompany(db: D1Database, userId: string) {
  const id = `personal-${userId}`;
  await db.batch([
    db.prepare('INSERT INTO "organization" ("id", "name", "slug", "createdAt") VALUES (?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT("id") DO NOTHING')
      .bind(id, "Personal company", id),
    db.prepare('INSERT INTO "member" ("id", "organizationId", "userId", "role", "createdAt") VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP) ON CONFLICT("id") DO NOTHING')
      .bind(id, id, userId, "admin"),
  ]);
}
