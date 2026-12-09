# Step 1 — Hello World

Live MCP server: https://learn-mcp-step-01.zakheerali-mcp.workers.dev/mcp

## What I built

This is a small MCP server that runs on Cloudflare Workers. It has two tools. `greet` takes a name and returns a greeting. `get_time` gives the current time in the timezone you ask for. It uses UTC if you leave the timezone blank.

The Worker uses the same HTTP handler for every request. The handler creates a fresh MCP server for each request so that two calls can run at the same time without sharing server state.

## How to run it

From the Step 1 folder, run:

```powershell
npm ci
npm run typecheck
npm test
npm run dev
```

In MCP Inspector, choose Streamable HTTP and enter `http://localhost:8787/mcp`. Try `greet` with `{"name":"Zakheer"}` and `get_time` with `{"timezone":"Asia/Karachi"}`.

To deploy, sign in with `npx wrangler login` and run `npm run deploy`. The MCP endpoint is the Worker URL with `/mcp` at the end. This Worker is public and needs no sign-in.

## What I tested

The TypeScript check passed. The local Workers runtime crashed on Windows before Vitest could run. On the deployed Worker, a smoke test checked 20 greetings at once and tested Karachi time, the UTC default, and an invalid timezone. I also called `greet` from Claude and ChatGPT.

## Reflection

- I learned how to connect a Cloudflare Worker to Claude and ChatGPT and call a tool from each chat.
- The hard part was checking whether ChatGPT really called the tool. I confirmed it by finding the connector activity above the reply.
- Next, I want to learn how to write clearer tool descriptions and validate tool inputs.
