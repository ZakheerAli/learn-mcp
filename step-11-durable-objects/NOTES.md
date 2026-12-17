https://learn-mcp-step-11.zakheerali-mcp.workers.dev/mcp

# Step 11 — Draft orders with Durable Objects

The Worker opens a Durable Object named for the verified company and user. The object holds one draft and a rolling write counter. Each write call reserves a permit in a storage transaction. Up to 20 permits are available per user and company in any rolling minute.

Submitting a draft sends the order to the existing Neon transaction. A retry uses the same request ID. After a confirmed save, the matching draft is cleared. A confirmed validation error preserves the draft so the user can fix the details. The alarm removes a draft after 24 hours without a change or submit attempt.

## Verification

- TypeScript and 10 local tests passed. The tests cover unique company and user names, concurrent calls to the counter with a transaction test double, draft retry behavior, and expiry logic.
- The Step 11 Worker is deployed with its own D1, KV and UserState Durable Object. The shared branch uses Hyperdrive. The enterprise route uses a TLS connection to its separate Neon branch because the account reached its Hyperdrive quota. The runtime secret contains the restricted connector credentials.
- The hosted MCP test built a two-line draft across separate requests. An invalid customer left the draft intact. A valid submit wrote the order to Neon and cleared the draft. The enterprise session listed its own orders and could not read the new shared-company order.
- The hosted rate-limit test allowed 20 writes, then refused the next write with a retry time. Reads and writes by the other demo user still worked.

## Client verification

ChatGPT loaded the two draft lines from separate messages, submitted order 38, and confirmed that the draft was empty. [Draft](./chatgpt-draft.png) · [Submit request](./chatgpt-submit.png) · [Empty draft](./chatgpt.png)

Claude loaded both draft lines, submitted order 39, and returned an empty draft with no submission pending. [Draft](./claude-draft.png) · [Submit request](./claude-submit.png) · [Empty draft](./claude.png)

Both clients displayed the rate-limit error. ChatGPT showed a retry time of 44 seconds and Claude showed 43 seconds. A rolling window counts writes from the same signed-in company and user across clients, so the position of the first rejection in one chat depends on earlier writes. The clean hosted test allowed 20 writes and rejected the 21st. [ChatGPT rate limit](./chatgpt-rate-limit.png) · [Claude rate limit](./claude-rate-limit.png)

## Reflection

I learned how a Durable Object keeps a draft order across separate tool calls.
The hardest part was checking that the draft cleared after a successful save. I compared the order ID and empty draft in both clients.
Next I want to learn how queues handle larger jobs in the background.
