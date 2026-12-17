import { Client } from "pg";
import type { QueryResult, QueryResultRow } from "pg";

export interface TenantQuery {
  query<Row extends QueryResultRow = QueryResultRow>(
    statement: string, values: unknown[],
  ): Promise<QueryResult<Row>>;
}

export async function forTenant<T>(
  connectionString: string, orgId: string, run: (db: TenantQuery) => Promise<T>,
) {
  if (!orgId) throw new Error("A verified company is required");
  const client = new Client({ connectionString, connectionTimeoutMillis: 5_000, query_timeout: 10_000 });
  client.on("error", (error: NodeJS.ErrnoException) => console.error("Sales connection failed", error.code));
  try {
    await client.connect();
    await client.query("BEGIN");
    try {
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
      const output = await run(client);
      await client.query("COMMIT");
      return output;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    }
  } finally {
    await client.end().catch(() => {});
  }
}
