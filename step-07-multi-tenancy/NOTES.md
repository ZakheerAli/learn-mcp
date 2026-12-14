https://learn-mcp-step-07.zakheerali-mcp.workers.dev/mcp

# Step 7 — Multi-tenancy

Stockroom keeps each company's sales and settings separate. Standard companies share a database. The enterprise company has a dedicated database in another Neon project.

The sign-in flow lets users choose a company they belong to. On every MCP request, the Worker checks the token and looks up the current membership in D1. Order and report tools use that company. The settings and membership tools also check the user's role for admin actions.

`get_order` is useful for the client demo. An order from the selected company can be read by ID. If the ID has no match for the current company, the tool says “Order not found.” A company admin can invite a verified email or remove a standard member. Reconnect to choose a different company.

See [TENANCY.md](./TENANCY.md) for the design decision and checks.

## Client verification

Both ChatGPT and Claude called `get_order` under each company. The shared account read order 7101 and received “Order not found” for 8201. The enterprise account read order 8201 and received “Order not found” for 7101.

| Company | ChatGPT | Claude |
| --- | --- | --- |
| Shared | [Screenshot](./chatgpt.png) | [Screenshot](./claude.png) |
| Enterprise | [Screenshot](./chatgpt-enterprise.png) | [Screenshot](./claude-enterprise.png) |

## Reflection

I learned how shared and dedicated databases can serve different companies from one MCP server.
The hardest part was checking that a company switch changed the database route. I tested it by reading different settings and orders from the two companies.
Next I want to learn how background jobs carry the same company context.
