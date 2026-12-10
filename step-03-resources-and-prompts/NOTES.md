https://learn-mcp-step-03.zakheerali-mcp.workers.dev/mcp

# Step 3 — Resources and Prompts

The Worker keeps four tools for creating, listing, reading, and deleting notes. Each saved note also has a read-only `note://{id}` resource. The `summarize_notes` prompt accepts an optional tag and asks the model to read matching notes and cite their titles.

The live smoke test passed for the notes tools, resource listing and reading, and prompt retrieval. Creating a test note also sent a resource list-change notification to an open listener.

Claude ran `summarize_notes`, read the demo note through its resource URI, and summarized both tasks correctly. ChatGPT returned the demo note through `list_notes`. The resource and prompt pickers were not visible in the ChatGPT session tested. MCP Inspector confirmed both `resources/read` and `prompts/get`.

## Reflection

I learned how tools, resources, and prompts work together in an MCP app.\
I found it hard to check resources and prompts across clients. I used Claude and MCP Inspector to verify them.\
Next, I will learn how Step 4 limits note access to the signed-in user.
