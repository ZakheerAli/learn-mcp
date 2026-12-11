import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { Client } from "pg";
import { seedDemo } from "./demo-data.mjs";

const base = process.env.STEP05_BASE_URL;
assert(base && process.env.DATABASE_URL, "Set STEP05_BASE_URL and DATABASE_URL.");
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
const challenge = await request(resource, { method: "POST" });
assert.equal(challenge.status, 401);
const metadataUrl = challenge.headers.get("www-authenticate")?.match(/resource_metadata="([^"]+)"/)?.[1];
assert(metadataUrl);
const metadata = await json(await request(metadataUrl));
assert.equal(metadata.resource, resource);
const issuer = new URL(metadata.authorization_servers[0]);
const oauth = await json(await request(new URL("/.well-known/oauth-authorization-server" + issuer.pathname, issuer)));
const client = await json(await post(oauth.registration_endpoint, {
  client_name: "Step 5 live smoke", redirect_uris: [redirect], grant_types: ["authorization_code"],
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
    name: "Step 5 Smoke Test", email: `step05-${randomBytes(8).toString("hex")}@example.com`,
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
      "io.modelcontextprotocol/clientInfo": { name: "step05-smoke", version: "1.0.0" },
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
assert.equal(Object.keys((await tool(seeded.token, "describe_schema")).tables).length, 5);
const summary = await tool(seeded.token, "answer_business_question", { question: "sales_summary" });
assert.equal(Number(summary.rows[0].orders), 36);
assert.equal(Number(summary.rows[0].line_items), 39);
assert.equal(Number((await tool(empty.token, "answer_business_question", { question: "sales_summary" })).rows[0].orders), 0);
assert.deepEqual((await tool(seeded.token, "compare_designs", { question: "revenue_by_city" })).conflictingCustomerCities[0].cities, ["Karachi", "Lahore"]);
console.log("PASS: live discovery, two working OAuth accounts, all three tools, and cross-company report isolation.");
