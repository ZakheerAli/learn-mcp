import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createOrder, unavailable } from "./order-tools.ts";
import type { CompanyData } from "./tenant-router.ts";
import type { UserState } from "./user-state.ts";

const id = z.number().int().positive().max(2_147_483_647);
const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, openWorldHint: false, idempotentHint: false };

export function draftFailure(message: string) {
  return { isError: true, content: [{ type: "text" as const, text: message }] };
}

function result(data: Record<string, unknown>) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: data };
}

export function registerDraftTools(server: McpServer, state: DurableObjectStub<UserState>, data: CompanyData, orgId: string) {
  server.registerTool("add_to_draft", {
    description: "Add a product quantity to the signed-in user's draft order. Repeated additions increase the quantity.",
    inputSchema: z.strictObject({ product_id: id, quantity: z.number().int().min(1).max(10_000) }),
    annotations: write,
  }, async line => {
    const response = await state.addLine(line);
    return response.error ? draftFailure(response.error) : result({ items: response.items });
  });

  server.registerTool("view_draft", {
    description: "View the signed-in user's draft order.",
    annotations: readOnly,
  }, async () => {
    const { items, submission_pending } = await state.viewDraft();
    return result({ items, submission_pending });
  });

  server.registerTool("clear_draft", {
    description: "Clear the user's unsent draft only after confirmation. A pending submission can be retried.",
    inputSchema: z.strictObject({ confirm: z.literal(true) }),
    annotations: { ...write, destructiveHint: true, idempotentHint: true },
  }, async () => await state.clearDraft() ? result({ cleared: true }) : draftFailure("Retry the pending submission before clearing the draft."));

  server.registerTool("submit_draft", {
    description: "Create an order from the current draft after the user confirms. Retry with the same customer and date if the result is uncertain.",
    inputSchema: z.strictObject({ customer_id: id, sold_on: z.iso.date(), confirm: z.literal(true) }),
    annotations: write,
  }, async ({ customer_id, sold_on }) => {
    const prepared = await state.prepareOrder(customer_id, sold_on);
    if (!prepared.order) return draftFailure(prepared.error);
    const response = await createOrder(data, orgId, prepared.order);
    if ("structuredContent" in response) await state.finishOrder(prepared.order.request_id, true);
    else if (response.content[0]?.text === unavailable) await state.finishOrder(prepared.order.request_id, false);
    return response;
  });
}
