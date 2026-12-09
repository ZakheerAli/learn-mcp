import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { expect, test } from "vitest";
import worker from "../src/index";

const version = "2026-07-28";

async function requestMcp(method: string, id: number, name?: string, args = {}) {
  const headers = new Headers({
    Host: "localhost",
    "Content-Type": "application/json",
    Accept: "application/json",
    "MCP-Protocol-Version": version,
    "Mcp-Method": method,
  });
  if (name) headers.set("Mcp-Name", name);

  const request = new Request("http://localhost/mcp", {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params: {
        ...(name && { name, arguments: args }),
        _meta: {
          "io.modelcontextprotocol/protocolVersion": version,
          "io.modelcontextprotocol/clientInfo": { name: "step-01-tests", version: "1.0.0" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });

  const ctx = createExecutionContext();
  const response = await worker.fetch(request, {}, ctx);
  const body = await response.text();
  await waitOnExecutionContext(ctx);
  expect(response.status, body).toBe(200);
  const message = JSON.parse(body);
  expect(message).toMatchObject({ jsonrpc: "2.0", id });
  expect(message.error).toBeUndefined();
  return message.result;
}

test("lists both tools", async () => {
  expect(await requestMcp("tools/list", 1)).toMatchObject({
    tools: expect.arrayContaining([{ name: "greet" }, { name: "get_time" }].map(
      (tool) => expect.objectContaining(tool),
    )),
  });
});

test("returns the right greeting for 20 concurrent requests", async () => {
  const names = Array.from({ length: 20 }, (_, index) => `Learner ${index + 1}`);
  const results = await Promise.all(
    names.map((name, index) => requestMcp("tools/call", index + 1, "greet", { name })),
  );
  expect(results.map((result) => result.structuredContent.greeting)).toEqual(
    names.map((name) => `Hello, ${name}!`),
  );
});

test("returns a current timestamp for Karachi and defaults to UTC", async () => {
  const before = Date.now();
  const karachi = await requestMcp("tools/call", 1, "get_time", { timezone: "Asia/Karachi" });
  const utc = await requestMcp("tools/call", 2, "get_time");
  expect(karachi.structuredContent.timezone).toBe("Asia/Karachi");
  expect(utc.structuredContent.timezone).toBe("UTC");
  expect(Date.parse(karachi.structuredContent.instant)).toBeGreaterThanOrEqual(before);
  expect(Date.parse(utc.structuredContent.instant)).toBeLessThanOrEqual(Date.now());
});

test("returns a tool error for an invalid timezone", async () => {
  expect(await requestMcp("tools/call", 1, "get_time", { timezone: "Invalid/Zone" }))
    .toMatchObject({ isError: true });
});
