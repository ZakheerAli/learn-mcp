https://learn-mcp-step-06.zakheerali-mcp.workers.dev/mcp

# Step 6 — Production data tools

This Worker keeps OAuth and membership in its own D1 database. Hyperdrive pools connections to a separate Neon production branch. The development branch has the same schema and uses a local Hyperdrive connection override. Hyperdrive query caching is disabled so a cached read cannot carry results across company contexts.

The Worker connects as `stockroom_connector`. It can read sales tables and insert orders and items. It cannot change the schema or bypass row security. A separate restricted role owns the schema and runs normal migrations. Neon's bootstrap login is used only to create and provision those roles. Neither application role has TRUNCATE permission.

Every business table uses forced row security. The Worker takes the company ID from the verified token and confirms membership in D1. Each tool sets the company ID inside one transaction. Its queries also filter company data explicitly. The database clears the company setting when the transaction ends and returns no rows when it is missing.

- `list_orders` returns a bounded page, with filters for dates, customer, and product. A cursor keeps the next page on the same filters.
- `get_sales_summary` groups by month, product, or customer. It calculates revenue with the prices captured at sale.
- `create_order` validates IDs and quantities, captures the current price, and inserts the order and its lines in one transaction. Reusing the same request ID and input returns the earlier order.

## Isolation tests

The tests apply the real SQL migrations to local PostgreSQL via PGlite. They check that each business table has forced row security, that the connector cannot read staging, and that a missing company setting returns no rows. Trying to insert an order for another company fails. Rolling back an invalid item insert also rolls back its order. Changing a policy to accept any company makes that forbidden insert succeed in the test database, which shows why the write-boundary test is needed. Removing an explicit company filter is hidden by RLS for the connector, so a separate test runs the query from a privileged fixture session and detects the missing scope. These test changes are rolled back and are never deployed.

The real Neon role privileges and Hyperdrive configuration are checked separately from the local tests. The live smoke test creates two synthetic sign-ins, seeds one company, and checks isolation, pagination, summaries, order creation, and safe retry.

## Run locally

Use the Step 6 development branch in the Hyperdrive local connection override. Keep the database URI in ignored local settings. Use the restricted schema owner for migrations and demo seeding. The npm tests do not require a remote database.

## Live verification

The Step 6 Worker deployed with its own D1 and Hyperdrive bindings. Cloudflare reports that the Hyperdrive configuration has query caching disabled. In Neon, both application roles have NOBYPASSRLS and no TRUNCATE privilege on the sales tables. The live OAuth smoke test verified distinct pages, empty reports for an unseeded company, order creation, and idempotent replay. In Claude and ChatGPT, the first page returned orders 36, 35, and 34. The second page used the cursor and returned orders 33, 32, and 31. ChatGPT created order 37 and Claude created order 38 in the same demo company. Both calls returned replayed: false.

## Reflection

- I learned how to page through orders and keep each company's data separate.
- I found it hard to tell whether pagination worked. I checked that the second page continued from the first page's cursor and returned different orders.
- Next, I want to learn how to route each company to the right database.
