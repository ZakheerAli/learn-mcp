https://learn-mcp-step-09.zakheerali-mcp.workers.dev/mcp

# Step 9 — Generative UI in MCP Apps

Stockroom has three React widgets that run inside the chat. The orders tool links to a table, the sales summary tool links to a chart, and the order form opens from a read-only launcher. Each widget is bundled as a self-contained HTML resource. The tool results also include text and structured data for clients without an inline widget.

The form calls the existing create_order tool through the MCP Apps host only when someone presses Create order. A retry with the same details uses the same request ID. Every tool request reaches the Worker, which verifies the signed-in company again before it accesses Neon. Database row-level security applies to data used in widgets as well.

## Verification

- All three widget bundles built, TypeScript passed, and the six inherited tests passed. The offline policy evaluation still returned 10 of 10 expected passages in the top three and abstained on both off-topic questions.
- Local checks matched the three tools to their HTML resources and confirmed that opening the order form does not write an order.
- The Worker is deployed with separate D1, KV and Hyperdrive bindings for Step 9.
- The live server advertised each widget on its tool and returned all three HTML resources. Live checks also passed for table and chart data, the read-only form launcher, order creation and its error handling, safe retries, and refusal of a cross-company order read.
- The recent-orders widget rendered inline in Claude and ChatGPT. Both displayed orders 37, 36, 35, 34, and 33, newest first. [Claude](./claude.png) · [ChatGPT](./chatgpt.png)
- Chart rendering and the order-form button in the chat clients remain to be verified.

## Reflection

I learned that a tool can return an interactive screen alongside its data.
The hardest part was checking the widget in both clients. I compared the same five orders in Claude and ChatGPT.
Next I want to learn how to give the assistant a reusable sales playbook.
