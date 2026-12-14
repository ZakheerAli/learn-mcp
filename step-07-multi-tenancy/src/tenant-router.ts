import { forTenant } from "./database";
import type { TenantQuery } from "./database";
import type { TenantContext } from "./tenant";

interface Bindings {
  HYPERDRIVE_SHARED: Pick<Hyperdrive, "connectionString">;
  HYPERDRIVE_ENTERPRISE: Pick<Hyperdrive, "connectionString">;
}

export interface CompanyData {
  run<T>(work: (db: TenantQuery) => Promise<T>): Promise<T>;
}

export function selectDatabase(ctx: TenantContext, bindings: Bindings) {
  if (ctx.tier === "shared" && ctx.binding === "HYPERDRIVE_SHARED") return bindings.HYPERDRIVE_SHARED;
  if (ctx.tier === "enterprise" && ctx.binding === "HYPERDRIVE_ENTERPRISE") return bindings.HYPERDRIVE_ENTERPRISE;
  throw new Error("Tenant database is not configured");
}

export function routeTenant(ctx: TenantContext, bindings: Bindings): CompanyData {
  const database = selectDatabase(ctx, bindings);
  if (!database?.connectionString) throw new Error("Tenant database binding is missing");
  return { run: work => forTenant(database.connectionString, ctx.orgId, work) };
}
