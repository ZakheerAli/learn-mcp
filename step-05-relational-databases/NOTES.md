https://learn-mcp-step-05.zakheerali-mcp.workers.dev/mcp

# Step 5 — Relational databases

The Worker uses Better Auth and D1 for OAuth and membership. It uses Neon Postgres for sales reports. Each tool receives its company ID from a verified access token and a membership check. The report SQL is fixed and accepts only typed parameters.

## From spreadsheet to tables

- In the spreadsheet, three sales rows contain more than one product in a cell. The first normal form migration expands each item into a separate line.
- In second normal form, the order date and customer ID belong to the order header. They do not depend on a particular line number.
- In third normal form, the customer owns their current city and email, and the category owns its name. Products point to categories, and orders point to customers.
- The order line keeps the price charged at the time of sale. A later catalog price change leaves past revenue intact.

```mermaid
erDiagram
  CUSTOMERS ||--o{ ORDERS : places
  CATEGORIES ||--o{ PRODUCTS : groups
  ORDERS ||--o{ ORDER_ITEMS : contains
  PRODUCTS ||--o{ ORDER_ITEMS : appears_in
```

The demo covers 36 orders and 39 order lines in 2025. All primary and foreign keys include the company ID. The flat data lists one customer in both Lahore and Karachi. The normalized report uses the current city, Karachi, for that customer. An update to only one spreadsheet row can split revenue by city. A new customer needs a sale to appear in the spreadsheet, and deleting their last sale removes their details.

## Run the step

1. Apply the D1 auth migration to the separate Step 5 database.
2. Set `DATABASE_URL` to the Step 5 Neon branch connection string. Run `npm run db:migrate` with a database account that can create tables and views. Use a TLS-verified Neon connection.
3. Store the runtime connection string and `BETTER_AUTH_SECRET` as Worker secrets. Deploy. Sign in to create your personal company, then run `npm run db:seed -- <personal-company-id>` to load the demo data for that company.
4. Run `npm test` for the local database and metadata tests. Check one signed-in account in Claude and ChatGPT.

Suggested prompts: explain the sales schema, show monthly revenue, rank the top products, list repeat customers, and compare revenue by city between the spreadsheet and the normalized tables.

## Verification

All three SQL migrations ran on the Neon step-05 branch. The Worker deployed with its own D1 database. The live smoke test verified OAuth with two accounts, all three MCP tools, and isolation between their companies. A seeded company returned 36 orders and 39 lines. Its data stayed hidden from an unseeded company. ChatGPT described the five-table schema and returned 36 orders, 39 sales lines, and 58,110.00 revenue for the seeded company. Claude ran the same sales summary and returned matching totals. Claude also explained the five tables, their relationships, the company key, and the historical sale price.

## Reflection

- I learned how to split a sales spreadsheet into five related tables and keep each company's data separate.
- It was hard to understand why one customer appeared in two cities. Comparing the flat and normalized reports showed me how repeated data caused the mismatch.
- Next, I want to learn how Hyperdrive connects a Worker to Postgres.
