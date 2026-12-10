import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { AsyncLocalStorage } from "node:async_hooks";
import { registerNoteTools } from "./tools";

import { registerNotesContent } from "./content";

interface Env {
  NOTES: KVNamespace;
}

// Wrangler passes bindings to fetch. The request context keeps them scoped to that call.
const bindings = new AsyncLocalStorage<Env>();
const handler = createMcpHandler(() => {
  const env = bindings.getStore();
  if (!env) throw new Error("Missing Worker bindings");
  const server = new McpServer({ name: "learn-mcp-step-03", version: "0.1.0" });
  registerNoteTools(server, env.NOTES, () => handler.notify.resourcesChanged());
  registerNotesContent(server, env.NOTES);
  return server;
}, { route: "/mcp" });

export default {
  fetch(request: Request, env, ctx) {
    return bindings.run(env, () => handler(request, env, ctx));
  },
} satisfies ExportedHandler<Env>;
