import type { createAuth } from "./auth";

export function validInvitationId(id: string | null): id is string {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id ?? "");
}

const headers = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; form-action 'self'; frame-ancestors 'none'" };

export async function invitationPage(
  request: Request, auth: ReturnType<typeof createAuth>, db: D1Database, baseURL: string,
) {
  const id = new URL(request.url).pathname.split("/").at(-1) ?? "";
  if (!validInvitationId(id)) return new Response("Invitation unavailable.", { status: 404 });
  if (request.method !== "GET" && request.method !== "POST") return new Response(null, { status: 405 });

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return new Response(null, { status: 302, headers: { Location: new URL(`/login?invite=${id}`, baseURL).href } });
  const invitation = await db.prepare(`
    SELECT i.email FROM invitation i JOIN tenants t ON t.org_id = i.organizationId
    WHERE i.id = ? AND i.status = 'pending' AND t.closed_at IS NULL
  `).bind(id).first<{ email: string }>();
  if (!session.user.emailVerified || !invitation || session.user.email.toLowerCase() !== invitation.email.toLowerCase()) {
    return new Response("Sign in with the verified email address that received this invitation.", { status: 403 });
  }
  if (request.method === "GET") {
    return new Response("<!doctype html><title>Stockroom invitation</title><h1>Company invitation</h1><form method=post><button>Accept invitation</button></form>", { headers });
  }
  if (request.headers.get("Origin") !== new URL(baseURL).origin) return new Response("Invitation unavailable.", { status: 403 });
  try {
    await auth.api.acceptInvitation({ body: { invitationId: id }, headers: request.headers });
    return new Response("<!doctype html><title>Stockroom invitation</title><h1>Invitation accepted</h1><p>Reconnect your MCP app to choose this company.</p>", { headers });
  } catch {
    return new Response("Invitation unavailable.", { status: 404 });
  }
}
