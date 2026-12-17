import { forTenant } from "./database";
import type { TenantQuery } from "./database";
import type { TenantContext } from "./tenant";

interface Bindings {
  HYPERDRIVE_SHARED: Pick<Hyperdrive, "connectionString">;
  HYPERDRIVE_ENTERPRISE?: Pick<Hyperdrive, "connectionString">;
  ENTERPRISE_DATABASE_URL?: string;
}

export interface CompanyData {
  run<T>(work: (db: TenantQuery) => Promise<T>): Promise<T>;
}

export function selectDatabase(ctx: TenantContext, bindings: Bindings) {
  if (ctx.tier === "shared" && ctx.binding === "HYPERDRIVE_SHARED") return bindings.HYPERDRIVE_SHARED;
  if (ctx.tier === "enterprise" && ctx.binding === "HYPERDRIVE_ENTERPRISE") return bindings.HYPERDRIVE_ENTERPRISE ?? { connectionString: bindings.ENTERPRISE_DATABASE_URL };
  throw new Error("Tenant database is not configured");
}

export function routeTenant(ctx: TenantContext, bindings: Bindings): CompanyData {
  const connectionString = selectDatabase(ctx, bindings)?.connectionString;
  if (!connectionString) throw new Error("Tenant database binding is missing");
  return { run: work => forTenant(connectionString, ctx.orgId, work) };
}
