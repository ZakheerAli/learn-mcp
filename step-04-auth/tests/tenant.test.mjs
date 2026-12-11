import assert from "node:assert/strict";
import { test } from "node:test";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { registerNoteTools } from "../src/tools.ts";
import { registerNotesContent } from "../src/content.ts";
import { canListCompanyMembers, notePrefix } from "../src/tenant.ts";

test("notes and resources stay inside the current company and user", async () => {
  const rows = new Map();
  const kv = {
    put: async (key, value, { metadata }) => rows.set(key, { value, metadata }),
    get: async key => rows.has(key) ? JSON.parse(rows.get(key).value) : null,
    delete: async key => rows.delete(key),
    list: async ({ prefix }) => ({
      list_complete: true,
      keys: [...rows].filter(([key]) => key.startsWith(prefix))
        .map(([name, { metadata }]) => ({ name, metadata })),
    }),
  };
  function client(organizationId, userId) {
    const server = new McpServer({ name: "step-04-test", version: "1.0.0" });
    const prefix = notePrefix({ organizationId, userId, role: "member" });
    registerNoteTools(server, kv, prefix);
    registerNotesContent(server, kv, prefix);
    const handler = createMcpHandler(() => server);
    return async (method, params) => {
      const headers = { "Content-Type": "application/json", Accept: "application/json",
        "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": method };
      if (params.name || params.uri) headers["Mcp-Name"] = params.name || params.uri;
      const response = await handler.fetch(new Request("https://test.example/mcp", {
        method: "POST", headers, body: JSON.stringify({
          jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
            "io.modelcontextprotocol/clientInfo": { name: "test", version: "1.0.0" },
            "io.modelcontextprotocol/clientCapabilities": {},
          } },
        }),
      }));
      assert.equal(response.status, 200);
      return response.json();
    };
  }

  const owner = client("company-a", "alice");
  const coworker = client("company-a", "bob");
  const otherCompany = client("company-b", "alice");
  const { result } = await owner("tools/call", {
    name: "create_note", arguments: { title: "Inventory", body: "Count stock", tag: "demo" },
  });
  const { id, tag } = result.structuredContent;
  assert.equal((await owner("resources/read", { uri: "note://" + id })).result.contents[0].text, "Count stock");
  for (const outsider of [coworker, otherCompany]) {
    assert.deepEqual((await outsider("tools/call", { name: "list_notes", arguments: {} })).result.structuredContent.notes, []);
    assert.equal((await outsider("tools/call", { name: "get_note", arguments: { id, tag } })).result.isError, true);
    assert.equal((await outsider("tools/call", { name: "delete_note", arguments: { id, tag, confirm: true } })).result.isError, true);
    assert.ok((await outsider("resources/read", { uri: "note://" + id })).error);
  }
});

test("company member is denied admin access", () => {
  const membership = { organizationId: "company-a", userId: "bob" };
  assert.equal(canListCompanyMembers({ ...membership, role: "member" }), false);
  assert.equal(canListCompanyMembers({ ...membership, role: "admin" }), true);
});
