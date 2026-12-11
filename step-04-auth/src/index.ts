import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { createAuth } from "./auth";
import { authPage } from "./auth-page";
import { registerNotesContent } from "./content";
import { canListCompanyMembers, findMembership, notePrefix } from "./tenant";
import { registerNoteTools } from "./tools";

interface Env {
  DB: D1Database;
  NOTES: KVNamespace;
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const auth = createAuth(env.DB, env.BETTER_AUTH_URL, env.BETTER_AUTH_SECRET);

    if (request.method === "GET" && ["/login", "/company", "/consent"].includes(url.pathname)) {
      return authPage(request, auth, env.DB);
    }

    if (request.method === "GET" && url.pathname === "/api/auth/oauth2/authorize") {
      const response = await auth.handler(request);
      if (response.status !== 200 || !response.headers.get("Content-Type")?.includes("application/json")) {
        return response;
      }

      // The authorize endpoint is browser-facing, even when the connector probes it with fetch.
      const result = await response.clone().json<{ redirect?: boolean; url?: string }>();
      if (result.redirect !== true || typeof result.url !== "string") return response;
      const target = new URL(result.url, env.BETTER_AUTH_URL);
      if (target.protocol !== "https:" && target.protocol !== "http:") return response;
      const headers = new Headers(response.headers);
      headers.delete("Content-Type");
      headers.delete("Content-Length");
      headers.set("Location", target.href);
      headers.set("Cache-Control", "no-store");
      return new Response(null, { status: 302, headers });
    }

    if (url.pathname !== "/mcp") {
      return auth.handler(request);
    }

    const resource = new URL("/mcp", env.BETTER_AUTH_URL).href;
    return requireMcpAuth(auth, async (authorizedRequest, claims) => {
      if (typeof claims.sub !== "string" || typeof claims.stockroom_company_id !== "string") {
        return new Response("Company authorization required", { status: 403 });
      }
      const membership = await findMembership(env.DB, claims.sub, claims.stockroom_company_id);
      if (!membership) return new Response("Company membership required", { status: 403 });

      const handler = createMcpHandler(() => {
        const server = new McpServer({ name: "learn-mcp-step-04", version: "0.1.0" });
        const prefix = notePrefix(membership);
        registerNoteTools(server, env.NOTES, prefix);
        registerNotesContent(server, env.NOTES, prefix);
        server.registerTool("list_company_members", {
          description: "List member names and roles for the signed-in company. Requires an admin role.",
          annotations: { readOnlyHint: true, destructiveHint: false },
        }, async () => {
          if (!canListCompanyMembers(membership)) {
            return {
              isError: true,
              content: [{ type: "text", text: "403 Forbidden: company admin access is required." }],
            };
          }
          const { results } = await env.DB.prepare(
            'SELECT "user"."name", "member"."role" FROM "member" JOIN "user" ON "member"."userId" = "user"."id" WHERE "member"."organizationId" = ? ORDER BY "user"."name", "user"."id" LIMIT 100',
          ).bind(membership.organizationId).all<{ name: string; role: string }>();
          return {
            content: [{ type: "text", text: JSON.stringify(results) }],
            structuredContent: { members: results },
          };
        });
        return server;
      });
      return handler.fetch(authorizedRequest);
    }, { resource })(request);
  },
} satisfies ExportedHandler<Env>;
