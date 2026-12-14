import { validInvitationId } from "./invitations";
import type { createAuth } from "./auth";

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export async function authPage(
  request: Request, auth: ReturnType<typeof createAuth>, db: D1Database,
) {
  const { pathname, searchParams } = new URL(request.url);
  let body: string;
  if (pathname === "/login") {
    body = `<form>
      <label>Email <input type="email" name="email" autocomplete="email" required></label>
      <label>Password <input type="password" name="password" minlength="8" required></label>
      <label>Name for a new account <input name="name" autocomplete="name" maxlength="100"></label>
      <button value="sign-in">Sign in</button>
      <button value="sign-up">Create account</button>
    </form>`;
  } else if (pathname === "/company") {
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session) return new Response("Sign in first.", { status: 401 });
    const { results } = await db.prepare(
      'SELECT "organization"."id", "organization"."name" FROM "organization" JOIN "member" ON "organization"."id" = "member"."organizationId" JOIN tenants ON tenants.org_id = "organization"."id" WHERE tenants.closed_at IS NULL AND "member"."userId" = ? ORDER BY "organization"."name", "organization"."id"',
    ).bind(session.user.id).all<{ id: string; name: string }>();
    const options = results.map(({ id, name }) =>
      `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`).join("");
    body = `<form><label>Company <select name="organizationId" required>${options}</select></label>
      <button value="company">Continue</button></form>`;
  } else {
    const client = escapeHtml(searchParams.get("client_id") ?? "");
    const scopes = escapeHtml(searchParams.get("scope") ?? "");
    body = `<p>Allow this client to connect to your selected Stockroom company?</p>
      <p>Client: <code>${client}</code></p><p>Scopes: <code>${scopes}</code></p>
      <form><button value="allow">Allow</button><button value="deny">Deny</button></form>`;
  }

  const invite = pathname === "/login" ? searchParams.get("invite") : null;
  const invitationTarget = validInvitationId(invite) ? "/invitations/" + invite : null;
  const nonce = crypto.randomUUID();
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Stockroom sign-in</title><main><h1>Stockroom</h1>${body}
    <p role="status"></p></main>
    <script nonce="${nonce}">
      const form = document.querySelector("form");
      const status = document.querySelector('[role="status"]');
      const invitationTarget = ${JSON.stringify(invitationTarget)};
      const oauth_query = invitationTarget ? "" : location.search.slice(1);
      async function post(path, body) {
        const response = await fetch("/api/auth/" + path, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || result.error || "Request failed.");
        return result;
      }
      form.addEventListener("submit", async event => {
        event.preventDefault();
        const action = event.submitter.value;
        const fields = Object.fromEntries(new FormData(form));
        const buttons = Array.from(form.querySelectorAll("button"));
        buttons.forEach(button => { button.disabled = true; });
        status.textContent = "";
        try {
          let result;
          if (action === "sign-in" || action === "sign-up") {
            const { email, password, name } = fields;
            if (action === "sign-up" && !name.trim()) throw new Error("Enter your name to create an account.");
            result = await post(action + "/email", {
              email, password, ...(action === "sign-up" ? { name: name.trim() } : {}), ...(oauth_query ? { oauth_query } : {}),
            });
          } else if (action === "company") {
            await post("organization/set-active", { organizationId: fields.organizationId });
            result = await post("oauth2/continue", { postLogin: true, oauth_query });
          } else {
            result = await post("oauth2/consent", { accept: action === "allow", oauth_query });
          }
          if (invitationTarget) { location.assign(invitationTarget); return; }
          if (!result.redirect || !result.url) throw new Error("Reopen the connector to continue authorization.");
          location.assign(result.url);
        } catch (error) {
          status.textContent = error.message;
        } finally {
          buttons.forEach(button => { button.disabled = false; });
        }
      });
    </script></html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
    },
  });
}
