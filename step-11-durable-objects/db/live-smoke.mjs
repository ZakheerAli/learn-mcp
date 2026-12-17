import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { Client } from "pg";
import { seedDemo } from "./demo-data.mjs";

const base = process.env.STEP11_BASE_URL;
assert(base && process.env.DATABASE_URL, "Set STEP11_BASE_URL and DATABASE_URL.");
const resource = new URL("/mcp", base).href;
const adminChecks = process.env.STEP11_REMOTE_ADMIN === "true";
const fixtureHost = "https://learn-mcp-step-11.zakheerali-mcp.workers.dev";
if (adminChecks) assert.equal(base, fixtureHost);
function fixtureSql(statement) {
  assert(adminChecks);
  const cli = process.env.STEP11_WRANGLER_JS ?? fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
  const result = spawnSync(process.execPath, [cli, "d1", "execute", "learn-mcp-step-11-auth", "--remote",
    "--json", "--command", statement], { encoding: "utf8" });
  assert.equal(result.status, 0, "Step 11 fixture update failed");
  return JSON.parse(result.stdout).flatMap(item => item.results);
}
function fixtureCompany(company) {
  assert.match(company, /^personal-[a-zA-Z0-9_-]+$/);
  return company;
}
const redirect = "http://127.0.0.1:34182/callback";
async function request(url, init) {
  const retryable = !init?.method || ["/api/auth/organization/set-active", "/api/auth/oauth2/register"].includes(new URL(url).pathname);
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20_000), ...init });
    if (response.status !== 503 || attempt === 2 || !retryable) return response;
    await response.body?.cancel();
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
}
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
  client_name: "Step 11 live smoke", redirect_uris: [redirect], grant_types: ["authorization_code"],
  response_types: ["code"], token_endpoint_auth_method: "none", application_type: "native", scope: "openid",
}));

async function signIn(sessionCookie, selectedCompany) {
  const verifier = randomBytes(48).toString("base64url");
  const state = randomBytes(18).toString("hex");
  const authorize = new URL(oauth.authorization_endpoint);
  authorize.search = new URLSearchParams({
    client_id: client.client_id, redirect_uri: redirect, response_type: "code",
    scope: "openid", state, resource,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  });
  const login = await request(authorize, { headers: { Accept: "text/html", ...(sessionCookie ? { Cookie: sessionCookie } : {}) } });
  assert.equal(login.status, 302);
  let next = new URL(login.headers.get("location"), base);
  const cookies = new Map(sessionCookie ? sessionCookie.split("; ").map(pair => [pair.split("=")[0], pair]) : []);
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
  const email = "step11-" + randomBytes(8).toString("hex") + "@example.com";
  const password = randomBytes(24).toString("base64url");
  if (!sessionCookie) {
    assert.equal(next.pathname, "/login");
    next = new URL((await authenticate("sign-up/email", {
      name: "Step 11 Smoke Test", email, password, oauth_query: next.search.slice(1),
    })).url, base);
  }
  assert.equal(next.pathname, "/company");
  const companyPage = await (await request(next, { headers: { Cookie: cookie() } })).text();
  const companies = [...companyPage.matchAll(/<option value="([^"]+)"/g)].map(match => match[1]);
  const company = selectedCompany ?? companies[0];
  assert(companies.includes(company), "Company missing from OAuth picker");
  await authenticate("organization/set-active", { organizationId: company });
  next = new URL((await authenticate("oauth2/continue", { postLogin: true, oauth_query: next.search.slice(1) })).url, base);
  if (next.pathname === "/consent") {
    next = new URL((await authenticate("oauth2/consent", { accept: true, oauth_query: next.search.slice(1) })).url, base);
  }
  assert.equal(next.origin + next.pathname, redirect);
  assert.equal(next.searchParams.get("state"), state);
  const code = next.searchParams.get("code");
  assert(code);
  const tokens = await json(await request(oauth.token_endpoint, {
    method: "POST", body: new URLSearchParams({
      grant_type: "authorization_code", code, code_verifier: verifier,
      client_id: client.client_id, redirect_uri: redirect, resource,
    }),
  }));
  return { company, token: tokens.access_token, email, cookie: cookie() };
}
let id = 0;
async function call(token, name, args = {}) {
  const version = "2026-07-28";
  const body = {
    jsonrpc: "2.0", id: ++id, method: "tools/call",
    params: { name, arguments: args, _meta: {
      "io.modelcontextprotocol/protocolVersion": version,
      "io.modelcontextprotocol/clientInfo": { name: "step11-smoke", version: "1.0.0" },
      "io.modelcontextprotocol/clientCapabilities": {},
    } },
  };
  const response = await json(await post(resource, body, {
    Authorization: "Bearer " + token, Accept: "application/json", "MCP-Protocol-Version": version,
    "Mcp-Method": "tools/call", "Mcp-Name": name,
  }));
  return response.result;
}
async function tool(token, name, args = {}) {
  const result = await call(token, name, args);
  assert(!result?.isError && result?.structuredContent, `Tool failed: ${name}`);
  return result.structuredContent;
}
async function signInWithRetry(sessionCookie, selectedCompany) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await signIn(sessionCookie, selectedCompany);
    } catch (error) {
      if (attempt >= 2 || !String(error.message).includes("HTTP 503")) throw error;
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
}
const seeded = await signInWithRetry();
const empty = await signInWithRetry();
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
const settings = { currency: "EUR", fiscal_start_month: 4, sales_threshold: "25000.00" };
assert.deepEqual(await tool(seeded.token, "update_company_settings", settings), settings);
assert.deepEqual(await tool(seeded.token, "get_company_settings"), settings);
assert.equal((await tool(empty.token, "get_company_settings")).currency, "PKR");
assert.equal((await call(empty.token, "get_order", { order_id: created.order_id })).isError, true);
assert.equal((await call(empty.token, "get_order", { order_id: 999999 })).isError, true);
assert.equal((await call(empty.token, "get_order", { order_id: created.order_id, org_id: seeded.company })).isError, true);

if (adminChecks) {
  assert(process.env.ENTERPRISE_DATABASE_URL);
  const shared = fixtureCompany(seeded.company);
  const dedicated = fixtureCompany(empty.company);
  fixtureSql(`UPDATE tenants SET tier='enterprise', binding='HYPERDRIVE_ENTERPRISE' WHERE org_id='${dedicated}'`);
  const enterprise = new Client({ connectionString: process.env.ENTERPRISE_DATABASE_URL });
  try {
    await enterprise.connect();
    await seedDemo(enterprise, dedicated);
  } finally {
    await enterprise.end();
  }
  assert.deepEqual((await tool(empty.token, "list_orders", { limit: 3 })).orders.map(order => order.order_id), [36,35,34]);
  assert.equal((await tool(empty.token, "list_my_companies")).companies[0].tier, "enterprise");
  const enterpriseSettings = { ...settings, currency: "GBP" };
  assert.deepEqual(await tool(empty.token, "update_company_settings", enterpriseSettings), enterpriseSettings);
  assert.deepEqual(await tool(empty.token, "get_company_settings"), enterpriseSettings);
  assert.deepEqual(await tool(seeded.token, "get_company_settings"), settings);
  const enterpriseOrder = await tool(empty.token, "create_order", { ...draft, sold_on: "2025-12-31", request_id: crypto.randomUUID() });
  const secondEnterpriseOrder = await tool(empty.token, "create_order", { ...draft, request_id: crypto.randomUUID() });
  assert.notEqual(secondEnterpriseOrder.order_id, created.order_id);
  {
    assert.equal((await call(seeded.token, "get_order", { order_id: secondEnterpriseOrder.order_id })).isError, true);
    assert.equal((await tool(empty.token, "get_order", { order_id: enterpriseOrder.order_id })).sold_on, "2025-12-31");
    assert.equal((await tool(seeded.token, "get_order", { order_id: created.order_id })).sold_on, draft.sold_on);
  }

  const invitation = await tool(seeded.token, "invite_member", { email: empty.email });
  const unaffiliated = await post(new URL("/api/auth/organization/set-active", base),
    { organizationId: shared }, { Origin: base, Cookie: empty.cookie });
  assert(!unaffiliated.ok, "An unaffiliated user could select the shared company");
  const url = invitation.invitation_url;
  const pageRequest = { headers: { Cookie: empty.cookie } };
  assert.equal((await request(url, pageRequest)).status, 403);
  assert.match(empty.email, /^step11-[a-f0-9]+@example\.com$/);
  fixtureSql(`UPDATE user SET emailVerified=1 WHERE email='${empty.email}'`);
  for (let attempt = 0; attempt < 3; attempt++) {
    const accept = await request(url, {
      method: "POST", headers: { Cookie: empty.cookie, Origin: base },
    });
    if (accept.status !== 503) {
      assert.equal(accept.status, 200, "Verified fixture invite acceptance failed");
      break;
    }
    await accept.body?.cancel();
    if ((await tool(empty.token, "list_my_companies")).companies.length === 2) break;
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  assert.equal((await tool(empty.token, "list_my_companies")).companies.length, 2);
  const sharedMember = await signInWithRetry(empty.cookie, shared);
  assert.deepEqual(await tool(sharedMember.token, "get_company_settings"), settings);
  assert.equal((await call(sharedMember.token, "update_company_settings", settings)).isError, true);
  const dedicatedAgain = await signInWithRetry(empty.cookie, dedicated);
  assert.deepEqual(await tool(dedicatedAgain.token, "get_company_settings"), enterpriseSettings);
  assert.deepEqual(await tool(sharedMember.token, "get_company_settings"), settings);
  assert.deepEqual(await tool(seeded.token, "remove_member", { email: empty.email, confirm: true }), { removed: true });
  assert.equal((await tool(empty.token, "list_my_companies")).companies.length, 1);

  const afterRemoval = await post(resource, { jsonrpc: "2.0", id: 1, method: "tools/list" }, {
    Authorization: "Bearer " + sharedMember.token, Accept: "application/json",
  });
  assert.equal(afterRemoval.status, 403);
  fixtureSql(`UPDATE member SET role='member' WHERE organizationId='${shared}'`);
  assert.equal((await call(seeded.token, "update_company_settings", settings)).isError, true);
  const revoked = await fixtureSql(`DELETE FROM member WHERE organizationId='${shared}' RETURNING id`);
  assert.equal(revoked.length, 1);
  const denied = await post(resource, { jsonrpc: "2.0", id: 1, method: "tools/list" }, {
    Authorization: "Bearer " + seeded.token, Accept: "application/json",
  });
  assert.equal(denied.status, 403);

  console.log("PASS: live dedicated routing, tenant cache isolation, verified invitation, company switching, member removal, and immediate enforcement of a role change or revoked membership.");
}
console.log("PASS: live OAuth, Hyperdrive pagination, isolated summaries, transactional writes, safe retry, and cross-company order refusal.");
