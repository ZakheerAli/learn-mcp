# Step 7 tenancy decision

| Model | Isolation | Cost and operations |
| --- | --- | --- |
| Shared tables with an organization key | Row-level policies and explicit query filters isolate rows. Companies share compute, storage, and the backup schedule. | One schema rollout. Shared capacity can create noisy neighbors and individual restores need a tenant-specific export. |
| Separate schemas in one database | Each company gets its own tables. Roles and schema routing separate access, while compute and backups remain shared. | More schema copies to migrate. One database still shares capacity and its recovery boundary. |
| Dedicated database | Separate database connection, credentials, storage and recovery boundary. A separate project also isolates compute. | Additional resources per company, with extra migration and monitoring work. Supports stronger separation when contracts or retention policies call for it. |

Stockroom uses shared tables for standard companies and a separate Neon project for one enterprise company. Both routes use the same schema and row-level policies. The dedicated project can be monitored, backed up and recovered separately. The bridge model would add migration work for each tenant while keeping the same shared capacity.

## Request flow

Better Auth verifies the MCP token. The Worker uses its subject and company claim to load the current role and database route from D1 on every request. Unknown, closed, or inaccessible companies get HTTP 403. Company changes go through the OAuth company picker. A token keeps its selected company until a new connection authorizes a different one. The database binding is selected from a fixed pair by the verified context. Tools take business IDs such as an order ID, and company and user routing stays server-side.

Both Hyperdrive configs use restricted logins without RLS bypass. Each operation sets the organization for one database transaction. Scoped joins and filters include the organization key. Forced RLS checks both reading and writing. Hyperdrive query caching is disabled. Company settings use encoded organization keys in KV with a short cache lifetime and invalidation after a write. Membership and authorization always come from D1.

The admin tools change company settings, create invitation links and remove standard members. The recipient signs in with the verified email on the invitation. The browser submits acceptance and Better Auth handles membership. This demo returns invitation links for manual sharing. Email delivery, self-service email verification and SSO are outside the demo deployment. Live invitation tests use an operator-verified synthetic account. The Worker exposes sales and company tools. There is no resource read route for note or order URIs.

## Running the checks

Run `npm run typecheck` and `npm test` from this folder. To run the hosted checks, set `STEP07_BASE_URL` and use a migration-owner PostgreSQL connection via `DATABASE_URL`. Run `node db/live-smoke.mjs`. For the full hosted suite, also provide the dedicated migration-owner connection as `ENTERPRISE_DATABASE_URL`, set `STEP07_REMOTE_ADMIN=true`, and use a Cloudflare login with permission to update the Step 7 D1 test fixtures. The script creates synthetic accounts and operates on their companies.

Use the migration owner URLs as SHARED_DATABASE_URL and ENTERPRISE_DATABASE_URL, then run npm run db:migrate:all to apply the PostgreSQL migrations on both databases. The fresh dedicated project first uses the bootstrap login to create the restricted roles, then the restricted owner for ongoing migrations. Keep the bootstrap and restricted-owner credentials out of Worker bindings. The two Hyperdrive bindings use only the connector login. D1 migration files are in `migrations/`.

## Verified results

- TypeScript and the Wrangler build passed. The Worker is deployed and the MCP endpoint requires OAuth.
- The local tests passed for current membership, tenant-scoped cache keys, explicit SQL filters, forced RLS, order pagination and transaction rollback.
- Both hosted PostgreSQL connections passed the restricted-role and forced RLS checks. Queries without a tenant could see zero orders and zero settings.
- The hosted suite passed OAuth, pagination, transactional order creation, safe retries, separate shared and enterprise settings, refusal of cross-company order reads, invitation acceptance for a verified fixture email, and immediate access checks after a demotion or removal.
- The hosted sign-in test succeeded for both pre-existing demo accounts after switching password hashing to the Worker's native scrypt. The original password hash format and parameters were preserved.
- Both prepared client demo accounts signed in through the live OAuth flow. Each account read its own order, and the cross-company lookup was refused in both directions. The member account's settings update was refused.
- The same member selected each company in the deployed OAuth picker. Each new token read the selected company's settings, and the earlier token still read its original company.
