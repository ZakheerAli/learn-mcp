import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { createAuth } from "./auth";
import { isCompanyAdmin, tenantKey } from "./tenant";
import type { TenantContext } from "./tenant";
import type { CompanyData } from "./tenant-router";

const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const currency = z.enum(["PKR", "USD", "EUR", "GBP"]);
const settings = z.strictObject({
  currency,
  fiscal_start_month: z.number().int().min(1).max(12),
  sales_threshold: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),
});
const defaultSettings = { currency: "PKR", fiscal_start_month: 1, sales_threshold: "10000.00" };
const email = z.email().max(254).transform(value => value.toLowerCase());
type Settings = z.infer<typeof settings>;

function result(values: Record<string, unknown>) {
  return { content: [{ type: "text" as const, text: JSON.stringify(values, null, 2) }], structuredContent: values };
}

function fail(text: string) {
  return { content: [{ type: "text" as const, text }], isError: true };
}

function adminRequired() {
  return fail("403 Forbidden: company admin access is required.");
}

export function registerCompanyTools(
  server: McpServer, tenant: TenantContext, data: CompanyData, db: D1Database,
  cache: KVNamespace, auth: ReturnType<typeof createAuth>, baseURL: string,
) {
  const key = tenantKey(tenant, "settings");

  server.registerTool("list_my_companies", {
    description: "List the signed-in user's company memberships. Reconnect to the connector and choose another company to switch.",
    annotations: readOnly,
  }, async () => {
    const { results } = await db.prepare(`
      SELECT o.name, m.role, t.tier, o.id = ? AS current
      FROM member m JOIN organization o ON o.id = m.organizationId
      JOIN tenants t ON t.org_id = o.id
      WHERE m.userId = ? AND t.closed_at IS NULL
      ORDER BY o.name, o.id
    `).bind(tenant.orgId, tenant.userId).all();
    return result({ companies: results.map(company => ({ ...company, current: Boolean(company.current) })),
      switch: "Reconnect and choose the other company." });
  });

  server.registerTool("get_company_settings", {
    description: "Read currency, the fiscal year starting month, and the sales threshold for the current company.",
    annotations: readOnly,
  }, async () => {
    const cached = settings.safeParse(await cache.get(key, "json").catch(() => null));
    if (cached.success) return result(cached.data);
    const row = await data.run(async client => (await client.query<Settings>(
      "SELECT currency, fiscal_start_month, sales_threshold::text FROM sales.company_settings WHERE org_id = $1", [tenant.orgId],
    )).rows[0]);
    const value = row ?? defaultSettings;
    if (row) await cache.put(key, JSON.stringify(value), { expirationTtl: 60 }).catch(() => {});
    return result(value);
  });

  server.registerTool("update_company_settings", {
    description: "Set company currency, fiscal starting month (1–12), and sales threshold as a decimal string. Admin only.",
    inputSchema: settings,
    annotations: { ...write, idempotentHint: true },
  }, async ({ currency, fiscal_start_month, sales_threshold }) => {
    if (!isCompanyAdmin(tenant.role)) return adminRequired();
    const value = await data.run(async client => (await client.query<Settings>(`
      INSERT INTO sales.company_settings (org_id, currency, fiscal_start_month, sales_threshold)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (org_id) DO UPDATE SET currency = EXCLUDED.currency,
        fiscal_start_month = EXCLUDED.fiscal_start_month, sales_threshold = EXCLUDED.sales_threshold
      WHERE sales.company_settings.org_id = $1
      RETURNING currency, fiscal_start_month, sales_threshold::text
    `, [tenant.orgId, currency, fiscal_start_month, sales_threshold])).rows[0]);
    await cache.delete(key).catch(() => {});
    return result(value);
  });

  server.registerTool("invite_member", {
    description: "Create a member invitation for the current company and return a link to share. Admin only. No email is sent.",
    inputSchema: z.strictObject({ email }),
    annotations: write,
  }, async ({ email }) => {
    if (!isCompanyAdmin(tenant.role)) return adminRequired();
    const { adapter } = await auth.$context;
    const id = crypto.randomUUID();
    const now = new Date();
    await adapter.create({
      model: "invitation", forceAllowId: true,
      data: { id, organizationId: tenant.orgId, inviterId: tenant.userId,
        email, role: "member", status: "pending", createdAt: now,
        expiresAt: new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000) },
    });
    return result({ invitation_url: new URL(`/invitations/${id}`, baseURL).href, expires_in_days: 3 });
  });

  server.registerTool("remove_member", {
    description: "Remove a standard member by email from the current company. Admin only. Administrators cannot be removed by this tool.",
    inputSchema: z.strictObject({ email, confirm: z.literal(true) }),
    annotations: { ...write, destructiveHint: true, idempotentHint: true },
  }, async ({ email }) => {
    if (!isCompanyAdmin(tenant.role)) return adminRequired();
    const { adapter } = await auth.$context;
    const user = await adapter.findOne<{ id: string }>({ model: "user", where: [{ field: "email", value: email }] });
    if (!user || user.id === tenant.userId) return fail("No removable member was found in this company.");
    const count = await adapter.deleteMany({
      model: "member", where: [{ field: "organizationId", value: tenant.orgId },
        { field: "userId", value: user.id }, { field: "role", value: "member" }],
    });
    if (!count) return fail("No removable member was found in this company.");
    return result({ removed: true });
  });
}
