import { createHash } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { CompanyData } from "./tenant-router";
import { listOrders, orderQueries, summaryQueries } from "./order-queries";
import { widgetUris } from "./widget-resources";

const id = z.number().int().positive().max(2_147_483_647);
const date = z.iso.date();
const dates = { from: date.optional(), to: date.optional() };
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const orderCursor = z.tuple([date, id, z.string().length(24)]);
export const unavailable = "The selected customer or product is unavailable. Check the IDs and try again.";
type OrderRow = { order_id: number; customer_id: number; sold_on: string; revenue: string; lines: number };

function output(data: Record<string, unknown>) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }], structuredContent: data };
}

function failure(text: string) {
  return { isError: true, content: [{ type: "text" as const, text }] };
}

class OrderInputError extends Error {}

function onError(error: unknown) {
  if (error instanceof OrderInputError) return failure(error.message);
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "23503") return failure(unavailable);
  console.error("Sales tool failed", code);
  return failure("Sales data is temporarily unavailable. Try again.");
}

function decodeCursor(value: string | undefined, fingerprint: string) {
  if (!value) return null;
  try {
    const parsed = orderCursor.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    return parsed[2] === fingerprint ? parsed : null;
  } catch {
    return null;
  }
}

export function registerOrderTools(server: McpServer, data: CompanyData, orgId: string) {
  server.registerTool("list_orders", {
    _meta: { ui: { resourceUri: widgetUris.orders } },
    description: "Show a recent orders table for this company, newest first. Reuse the next cursor with the same filters.",
    inputSchema: z.strictObject({
      ...dates, customer_id: id.optional(), product_id: id.optional(),
      limit: z.number().int().min(1).max(20).default(10),
      cursor: z.string().min(1).max(160).optional(),
    }),
    annotations: readOnly,
  }, async ({ from, to, customer_id, product_id, cursor, limit }) => {
    if (from && to && from > to) return failure("The start date must be on or before the end date.");
    const filters = [from ?? null, to ?? null, customer_id ?? null, product_id ?? null];
    const fingerprint = createHash("sha256").update(JSON.stringify([orgId, ...filters])).digest("hex").slice(0, 24);
    const position = decodeCursor(cursor, fingerprint);
    if (cursor && !position) return failure("The cursor is invalid for these filters. Start again without a cursor.");
    try {
      const rows = await data.run(async db => (await db.query<OrderRow>(
        listOrders, [orgId, ...filters, position?.[0] ?? null, position?.[1] ?? null, limit + 1],
      )).rows);
      const orders = rows.slice(0, limit);
      const last = orders.at(-1);
      const next = rows.length > limit && last
        ? Buffer.from(JSON.stringify([last.sold_on, last.order_id, fingerprint])).toString("base64url")
        : null;
      return output({ orders, next_cursor: next });
    } catch (error) {
      return onError(error);
    }
  });

  server.registerTool("get_sales_summary", {
    _meta: { ui: { resourceUri: widgetUris.sales } },
    description: "Show a sales chart grouped by month, product, or customer using the prices charged at sale.",
    inputSchema: z.strictObject({
      ...dates, by: z.enum(["month", "product", "customer"]),
      limit: z.number().int().min(1).max(20).default(12),
    }),
    annotations: readOnly,
  }, async ({ from, to, by, limit }) => {
    if (from && to && from > to) return failure("The start date must be on or before the end date.");
    try {
      const rows = await data.run(async db => (
        await db.query(summaryQueries[by], [orgId, from ?? null, to ?? null, limit])
      ).rows);
      return output({ by, rows });
    } catch (error) {
      return onError(error);
    }
  });

  server.registerTool("get_order", {
    description: "Read one order by ID from the company connected to the current session.",
    inputSchema: z.strictObject({ order_id: id }),
    annotations: readOnly,
  }, async ({ order_id }) => {
    try {
      const order = await data.run(async db => (await db.query(
        "SELECT order_id, customer_id, sold_on::text FROM sales.orders WHERE org_id = $1 AND order_id = $2",
        [orgId, order_id],
      )).rows[0]);
      return order ? output(order) : failure("Order not found.");
    } catch (error) {
      return onError(error);
    }
  });

  server.registerTool("open_order_form", {
    description: "Open a blank interactive order form when the user wants to enter and review details. Opening it does not create an order.",
    _meta: { ui: { resourceUri: widgetUris["order-form"] } },
    annotations: readOnly,
  }, async () => output({ message: "Enter the customer ID, sale date, product ID and quantity in the form. If the form is unavailable, ask for those details before calling create_order." }));

  server.registerTool("create_order", {
    description: "Create one order with its items and capture the current catalog prices. To retry safely, use the same request_id and order details.",
    inputSchema: z.strictObject({
      customer_id: id, sold_on: date, request_id: z.uuid().optional(),
      items: z.array(z.strictObject({ product_id: id, quantity: z.number().int().min(1).max(10_000) })).min(1).max(25),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ customer_id, sold_on, items, request_id }) => {
    return createOrder(data, orgId, { customer_id, sold_on, items, request_id });
  });
}

export async function createOrder(data: CompanyData, orgId: string, order: {
  customer_id: number;
  sold_on: string;
  items: { product_id: number; quantity: number }[];
  request_id?: string;
}) {
  const { customer_id, sold_on, items, request_id } = order;
  const productIds = items.map(item => item.product_id);
  if (new Set(productIds).size !== items.length) return failure("List each product once and combine its quantities.");
  const signature = createHash("sha256").update(JSON.stringify([
    customer_id, sold_on, items.map(item => [item.product_id, item.quantity]),
  ])).digest("hex");
  try {
    const order = await data.run(async db => {
      await db.query(orderQueries.lock, [orgId]);
      if (request_id) {
        const existing = (await db.query<{ order_id: number; request_signature: string }>(
          orderQueries.existing, [orgId, request_id],
        )).rows[0];
        if (existing) {
          if (existing.request_signature !== signature) throw new OrderInputError("This request ID has already been used with different order details.");
          return { order_id: existing.order_id, replayed: true };
        }
      }
      const customer = await db.query(orderQueries.customer, [orgId, customer_id]);
      const products = (await db.query<{ product_id: number; catalog_price: string }>(
        orderQueries.products, [orgId, productIds],
      )).rows;
      if (!customer.rows.length || products.length !== productIds.length) throw new OrderInputError(unavailable);
      const prices = new Map(products.map(product => [product.product_id, product.catalog_price]));
      const { order_id } = (await db.query<{ order_id: number }>(
        orderQueries.insert, [orgId, customer_id, sold_on, request_id ?? null, request_id ? signature : null],
      )).rows[0];
      await db.query(orderQueries.items, [
        orgId, order_id, items.map((_, index) => index + 1), productIds,
        items.map(item => item.quantity), productIds.map(productId => prices.get(productId)),
      ]);
      return { order_id, replayed: false };
    });
    return output({ ...order, customer_id, sold_on, item_count: items.length });
  } catch (error) {
    return onError(error);
  }
}
