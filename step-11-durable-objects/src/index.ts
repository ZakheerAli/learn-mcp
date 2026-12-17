import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { createAuth } from "./auth";
import { authPage } from "./auth-page";
import { registerOrderTools } from "./order-tools";
import { tenantFromClaims } from "./tenant";
import { routeTenant } from "./tenant-router";
import { registerCompanyTools } from "./company-tools";
import { invitationPage } from "./invitations";
import { registerRetrievalTools } from "./retrieval-tools";
import { registerWidgets } from "./widget-resources";
import { registerSkills } from "./skills";

import { UserState, userStateName } from "./user-state";
import { registerDraftTools } from "./draft-tools";
import { checkWriteLimit } from "./write-limit";

export { UserState };

interface Env {
  USER_STATE: DurableObjectNamespace<UserState>;
  DB: D1Database;
  AI: Ai;
  HYPERDRIVE_SHARED: Hyperdrive;
  HYPERDRIVE_ENTERPRISE?: Hyperdrive;
  ENTERPRISE_DATABASE_URL?: string;
  COMPANY_SETTINGS: KVNamespace;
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

    if (url.pathname.startsWith("/invitations/")) {
      return invitationPage(request, auth, env.DB, env.BETTER_AUTH_URL);
    }

    // Company writes from MCP use the checked tenant context. The browser
    // only needs this plugin endpoint to choose an active company at login.
    if (url.pathname.startsWith("/api/auth/organization/") && url.pathname !== "/api/auth/organization/set-active") {
      return new Response(null, { status: 404 });
    }

    if (url.pathname !== "/mcp") {
      return auth.handler(request);
    }

    const resource = new URL("/mcp", env.BETTER_AUTH_URL).href;
    return requireMcpAuth(auth, async (authorizedRequest, claims) => {
      const tenant = await tenantFromClaims(env.DB, claims);
      if (!tenant) return new Response("Company membership required", { status: 403 });
      const state = env.USER_STATE.get(env.USER_STATE.idFromName(userStateName(tenant)));
      const limit = await checkWriteLimit(authorizedRequest, state);
      if (limit) return limit;
      const data = routeTenant(tenant, env);
      const handler = createMcpHandler(() => {
        const server = new McpServer({ name: "learn-mcp-step-11", version: "0.1.0" });
        registerOrderTools(server, data, tenant.orgId);
        registerWidgets(server);
        registerDraftTools(server, state, data, tenant.orgId);
        registerSkills(server, tenant, data);
        registerCompanyTools(server, tenant, data, env.DB, env.COMPANY_SETTINGS, auth, env.BETTER_AUTH_URL);
        registerRetrievalTools(server, tenant, data, env.AI);
        return server;
      });
      return handler.fetch(authorizedRequest);
    }, { resource })(request);
  },
} satisfies ExportedHandler<Env>;
