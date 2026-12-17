import type { UserState } from "./user-state.ts";

const writes = new Set([
  "create_order", "add_to_draft", "clear_draft", "submit_draft",
  "update_company_settings", "invite_member", "remove_member",
  "add_policy_document", "update_company_playbook",
]);

export async function checkWriteLimit(request: Request, state: DurableObjectStub<UserState>) {
  if (request.method !== "POST") return;
  const call = await request.clone().json<{
    jsonrpc?: string; method?: string; id?: string | number; params?: { name?: string };
  }>().catch(() => null);
  if (call?.jsonrpc !== "2.0" || call.method !== "tools/call" || call.id == null ||
      !call.params?.name || !writes.has(call.params.name)) return;
  const retryAfter = await state.reserveWrite();
  if (retryAfter) {
    return Response.json({
      jsonrpc: "2.0", id: call.id, result: {
        isError: true,
        content: [{ type: "text", text: "429 Too many write tool calls. Try again in " + retryAfter + " seconds." }],
        structuredContent: { retry_after_seconds: retryAfter },
      },
    }, { headers: { "Retry-After": String(retryAfter), "Cache-Control": "no-store" } });
  }
}
