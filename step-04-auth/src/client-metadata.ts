const clientMetadataUrls = new Set([
  "https://chatgpt.com/oauth/client.json",
  "https://chatgpt.com/oauth/jwks.json",
  "https://claude.ai/oauth/mcp-oauth-client-metadata",
  "https://claude.ai/api/oauth/mcp-oauth-client-metadata",
]);

export async function fetchClientMetadataResource(input: RequestInfo | URL, init?: RequestInit) {
  const request = new Request(input, init);
  const isChatGptCallbackDocument = /^https:\/\/chatgpt\.com\/oauth\/[A-Za-z0-9_-]{1,128}\/client\.json$/.test(request.url);
  if (request.method !== "GET" || !(clientMetadataUrls.has(request.url) || isChatGptCallbackDocument)) {
    throw new Error("Unsupported OAuth client metadata URL");
  }
  const response = await fetch(request, { redirect: "manual" });
  if (response.status >= 300 && response.status < 400 && response.status !== 304) {
    throw new Error("OAuth client metadata redirects are disabled");
  }
  return response;
}
