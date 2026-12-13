import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchClientMetadataResource } from "../src/client-metadata.ts";

test("metadata fetch rejects redirects and keeps cache revalidation", async context => {
  const url = "https://chatgpt.com/oauth/client.json";
  for (const status of [301, 302, 303, 307, 308, 304]) {
    const mockedFetch = context.mock.method(globalThis, "fetch", (request, options) => {
      assert.equal(request.url, url);
      assert.equal(request.headers.get("If-None-Match"), '"cached"');
      assert.equal(options.redirect, "manual");
      return new Response(null, { status });
    });
    const response = fetchClientMetadataResource(url, { headers: { "If-None-Match": '"cached"' } });
    if (status === 304) assert.equal((await response).status, 304);
    else await assert.rejects(response, /redirects are disabled/);
    mockedFetch.mock.restore();
  }
  await assert.rejects(fetchClientMetadataResource("https://example.com/client.json"), /Unsupported/);
});
