import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

function createServer() {
  const server = new McpServer({ name: "learn-mcp-step-01", version: "0.1.0" });

  server.registerTool("greet", {
    description: "Return a friendly greeting for a person by name.",
    inputSchema: z.object({ name: z.string().trim().min(1).max(100) }),
  }, async ({ name }) => {
    const greeting = `Hello, ${name}!`;
    return { content: [{ type: "text", text: greeting }], structuredContent: { greeting } };
  });

  server.registerTool("get_time", {
    description: "Return the current time in an IANA timezone such as Asia/Karachi. Defaults to UTC.",
    inputSchema: z.object({ timezone: z.string().trim().min(1).max(100).optional() }),
  }, async ({ timezone = "UTC" }) => {
    const now = new Date();
    let formatter: Intl.DateTimeFormat;
    try {
      formatter = new Intl.DateTimeFormat("en-GB", {
        timeZone: timezone,
        dateStyle: "long",
        timeStyle: "long",
      });
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return {
        isError: true,
        content: [{ type: "text", text: "Use an IANA timezone such as Asia/Karachi or UTC." }],
      };
    }

    const localTime = formatter.format(now);
    return {
      content: [{ type: "text", text: `${localTime} (${timezone})` }],
      structuredContent: { timezone, localTime, instant: now.toISOString() },
    };
  });

  return server;
}

const handler = createMcpHandler(createServer, { route: "/mcp" });

export default {
  fetch(request: Request, env, ctx) {
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler;
