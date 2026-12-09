# Step 2 — Designing Good Tools

Live MCP server: https://learn-mcp-step-02.zakheerali-mcp.workers.dev/mcp

The Worker exposes four notes tools. Each note gets its own KV key. Listing returns titles and IDs, while reading one note returns its full text. The demo is public, so use sample notes.

The example in `examples/bad-tool.ts` is named `do_it` and accepts any fields. A model has little reason to pick it or know what to send. `create_note` says what it does, asks for a title and body, and returns the new ID. Read tools tell the client they are read-only. Deletion is marked destructive and asks for confirmation.

## Run it

From this folder, run `npm ci`, `npm run typecheck`, and `npm run dev`. Connect MCP Inspector to `http://localhost:8787/mcp`. Run `npm run deploy` to deploy to the configured KV namespace.

## Try it in Claude and ChatGPT

1. Save a note called “Stockroom checklist” that says “Count the shelves on Monday.” Tag it stockroom.
2. Show my stockroom notes.
3. Read the full Stockroom checklist note.
4. Delete the Stockroom checklist note. Check that the client asks for confirmation.
5. Show my stockroom notes again. KV may take a short time to reflect the change.

## Reflection

- I learned how a clear tool name and description help Claude and ChatGPT choose the right tool.
- I checked that both clients could save the same sample note.
- Next, I want to learn how to open a saved note as an MCP resource.
