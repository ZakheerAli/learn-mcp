https://learn-mcp-step-04.zakheerali-mcp.workers.dev/mcp

# Step 4 — Authorization with Better Auth and D1

Better Auth handles sign-in and OAuth. D1 stores users, sessions, companies, memberships, and OAuth records. On the first OAuth sign-in, the Worker creates a personal company for the user.

The user selects a company during OAuth. The Worker verifies the access token and checks current company membership in D1 before it handles an MCP request. KV note keys include the company ID and user ID. Both tools and resources use the same key prefix. Only company admins and owners can list company members.

Local tests cover note isolation, the company role check, and metadata redirects. The live smoke test confirmed OAuth discovery, two sign-ups, company selection, consent, token exchange, and isolation across two personal companies. One account could create, read, and delete its note. The other could not list, read, or delete it, including through the note resource. Claude sign-in succeeded. Claude created a note and listed one match for its tag. Its tool panel showed plain-text confirmations. ChatGPT opened the company selection and consent screens. After sign-in, its list_notes call found the demo note created in Claude under the same Stockroom account.

## Demo

[Silent screen walkthrough](demo.mp4) showing ChatGPT and the Step 4 code.

## Reflection

- I learned how OAuth and company membership control access to notes.
- The Claude login page did not open on my first try. After the redirect fix, I tested sign-in and note access in both Claude and ChatGPT.
- Next, I want to learn how Postgres can enforce tenant isolation.
