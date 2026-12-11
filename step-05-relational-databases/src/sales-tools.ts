import type { McpServer } from "@modelcontextprotocol/server";
import { Client } from "pg";
import { z } from "zod";
import { cityAnomalies, questions, reportQuery, schemaDescription } from "./sales-queries";

const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const questionInput = {
  question: z.enum(questions).describe("The fixed business report to run"),
  limit: z.number().int().min(1).max(25).default(10).describe("Maximum rows for ranked reports"),
};

function result(data: Record<string, unknown>) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }], structuredContent: data };
}

async function withDatabase(connectionString: string, run: (client: Client) => Promise<Record<string, unknown>>) {
  const client = new Client({ connectionString, connectionTimeoutMillis: 5_000, query_timeout: 10_000 });
  client.on("error", (error: NodeJS.ErrnoException) => console.error("Sales database connection error", error.code));
  try {
    await client.connect();
    return await result(await run(client));
  } catch (error) {
    console.error("Sales database query failed", (error as NodeJS.ErrnoException).code);
    return { isError: true, content: [{ type: "text" as const, text: "Sales data is temporarily unavailable. Try again." }] };
  } finally {
    await client.end().catch(() => {});
  }
}

export function registerSalesTools(server: McpServer, connectionString: string, orgId: string) {
  server.registerTool("describe_schema", {
    description: "Explain the five sales tables, their columns, tenant keys, and relationships.",
    annotations: readOnly,
  }, async () => result({ tables: schemaDescription, salePrice: "order_items.unit_price records the price charged at the time of sale." }));

  server.registerTool("answer_business_question", {
    description: "Run a named sales report for the signed-in company. Revenue uses the price charged at sale.",
    inputSchema: z.strictObject(questionInput),
    annotations: readOnly,
  }, async ({ question, limit }) => withDatabase(connectionString, async client => ({
    question,
    rows: (await client.query(reportQuery(question, orgId, limit, "normalized"))).rows,
  })));

  server.registerTool("compare_designs", {
    description: "Compare a named report from the original flat spreadsheet and the normalized sales tables for this company.",
    inputSchema: z.strictObject(questionInput),
    annotations: readOnly,
  }, async ({ question, limit }) => withDatabase(connectionString, async client => {
    const flat = (await client.query(reportQuery(question, orgId, limit, "flat"))).rows;
    const normalized = (await client.query(reportQuery(question, orgId, limit, "normalized"))).rows;
    const conflictingCustomerCities = (await client.query(cityAnomalies, [orgId])).rows;
    return {
      question, flat, normalized, conflictingCustomerCities,
      anomalies: {
        update: "Changing a city in only some repeated spreadsheet rows splits revenue across cities.",
        insert: "The spreadsheet requires a sale before a customer or product can be recorded.",
        delete: "Removing the last sale can erase the only record of its customer or product.",
      },
    };
  }));
}
