import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { Client } from "pg";
import { seedDemo } from "./demo-data.mjs";

const base = process.env.STEP06_BASE_URL;
assert(base && process.env.DATABASE_URL, "Set STEP06_BASE_URL and DATABASE_URL.");
const resource = new URL("/mcp", base).href;
const redirect = "http://127.0.0.1:34182/callback";
const request = (url, init) => fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20_000), ...init });
async function json(response) {
  assert(response.ok, `HTTP ${response.status} from ${new URL(response.url).pathname}`);
  return response.json();
}
const post = (url, body, headers = {}) => request(url, {
  method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
});
let challenge = await request(resource, { method: "POST" });
for (let attempt = 0; challenge.status === 404 && attempt < 6; attempt++) {
  await challenge.body?.cancel();
  await new Promise(resolve => setTimeout(resolve, 2_000));
  challenge = await request(resource, { method: "POST" });
}
assert.equal(challenge.status, 401);
const metadataUrl = challenge.headers.get("www-authenticate")?.match(/resource_metadata="([^"]+)"/)?.[1];
assert(metadataUrl);
const metadata = await json(await request(metadataUrl));
assert.equal(metadata.resource, resource);
const issuer = new URL(metadata.authorization_servers[0]);
const oauth = await json(await request(new URL("/.well-known/oauth-authorization-server" + issuer.pathname, issuer)));
const client = await json(await post(oauth.registration_endpoint, {
  client_name: "Step 6 live smoke", redirect_uris: [redirect], grant_types: ["authorization_code"],
  response_types: ["code"], token_endpoint_auth_method: "none", application_type: "native", scope: "openid",
}));

async function signIn() {
  const verifier = randomBytes(48).toString("base64url");
  const state = randomBytes(18).toString("hex");
  const authorize = new URL(oauth.authorization_endpoint);
  authorize.search = new URLSearchParams({
    client_id: client.client_id, redirect_uri: redirect, response_type: "code",
    scope: "openid", state, resource,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  });
  const login = await request(authorize, { headers: { Accept: "text/html" } });
  assert.equal(login.status, 302);
  let next = new URL(login.headers.get("location"), base);
  assert.equal(next.pathname, "/login");
  const cookies = new Map();
  const cookie = () => [...cookies.values()].join("; ");
  async function authenticate(path, body) {
    const response = await post(new URL("/api/auth/" + path, base), body, { Origin: base, Cookie: cookie() });
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(";")[0];
      cookies.set(pair.split("=")[0], pair);
    }
    if (response.status >= 300 && response.status < 400) return { url: response.headers.get("location") };
    return json(response);
  }
  next = new URL((await authenticate("sign-up/email", {
    name: "Step 6 Smoke Test", email: `step06-${randomBytes(8).toString("hex")}@example.com`,
    password: randomBytes(24).toString("base64url"), oauth_query: next.search.slice(1),
  })).url, base);
  assert.equal(next.pathname, "/company");
  const company = (await (await request(next, { headers: { Cookie: cookie() } })).text()).match(/<option value="([^"]+)"/)?.[1];
  assert(company);
  await authenticate("organization/set-active", { organizationId: company });
  next = new URL((await authenticate("oauth2/continue", { postLogin: true, oauth_query: next.search.slice(1) })).url, base);
  assert.equal(next.pathname, "/consent");
  next = new URL((await authenticate("oauth2/consent", { accept: true, oauth_query: next.search.slice(1) })).url, base);
  assert.equal(next.searchParams.get("state"), state);
  const code = next.searchParams.get("code");
  assert(code);
  const tokens = await json(await request(oauth.token_endpoint, {
    method: "POST", body: new URLSearchParams({
      grant_type: "authorization_code", code, code_verifier: verifier,
      client_id: client.client_id, redirect_uri: redirect, resource,
    }),
  }));
  return { company, token: tokens.access_token };
}
let id = 0;
async function tool(token, name, args = {}) {
  const version = "2026-07-28";
  const body = {
    jsonrpc: "2.0", id: ++id, method: "tools/call",
    params: { name, arguments: args, _meta: {
      "io.modelcontextprotocol/protocolVersion": version,
      "io.modelcontextprotocol/clientInfo": { name: "step06-smoke", version: "1.0.0" },
      "io.modelcontextprotocol/clientCapabilities": {},
    } },
  };
  const response = await json(await post(resource, body, {
    Authorization: "Bearer " + token, Accept: "application/json", "MCP-Protocol-Version": version,
    "Mcp-Method": "tools/call", "Mcp-Name": name,
  }));
  assert(!response.error && !response.result?.isError, `Tool failed: ${name}`);
  return response.result.structuredContent;
}
const [seeded, empty] = await Promise.all([signIn(), signIn()]);
assert.notEqual(seeded.company, empty.company);
const database = new Client({ connectionString: process.env.DATABASE_URL });
database.on("error", error => console.error("Live test database error", error.code));
try {
  await database.connect();
  await seedDemo(database, seeded.company);
} finally {
  await database.end();
}
const page = await tool(seeded.token, "list_orders", { limit: 3 });
assert.equal(page.orders.length, 3);
assert(page.next_cursor);
const next = await tool(seeded.token, "list_orders", { limit: 3, cursor: page.next_cursor });
assert.equal(next.orders.length, 3);
assert.ok(next.orders.every(o => !page.orders.some(p => p.order_id === o.order_id)));
assert.equal((await tool(empty.token, "list_orders")).orders.length, 0);
const draft = { customer_id: 1, sold_on: "2025-12-30", items: [{ product_id: 1, quantity: 2 }], request_id: crypto.randomUUID() };
const created = await tool(seeded.token, "create_order", draft);
assert(Number.isInteger(created.order_id));
assert.equal(created.replayed, false);
assert.deepEqual(await tool(seeded.token, "create_order", draft), { ...created, replayed: true });
const dec = await tool(seeded.token, "get_sales_summary", { by: "month", from: "2025-12-30", to: "2025-12-30" });
assert.equal(dec.rows[0].orders, 1);
assert.equal(dec.rows[0].units, 2);
assert.equal((await tool(empty.token, "get_sales_summary", { by: "month" })).rows.length, 0);
console.log("PASS: live OAuth, Hyperdrive pagination, isolated summaries, transactional order creation, and safe retry.");
