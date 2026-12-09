import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// This example is deliberately excluded from the deployed tool list.
export function registerBadTool(server: McpServer) {
  server.registerTool("do_it", { inputSchema: z.looseObject({}) }, async () => ({
    content: [{ type: "text", text: "Done." }],
  }));
}
