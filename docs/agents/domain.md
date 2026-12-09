# Domain docs

Klokkylen uses a single-context layout. Read the root `GLOSSARY.md` and the decisions in `docs/adr/` relevant to the work before exploring or proposing changes. Proceed with the sources that exist.

Use the glossary's terms in code, tests, tickets, and proposals. When a missing term reflects a real gap, raise it during domain modeling. If a proposal conflicts with an existing ADR, name the decision and explain why it may need revisiting.

Record agreed terminology in `GLOSSARY.md`. Add an ADR under `docs/adr/` when an architectural decision merits a record.

## Change map

Point `CATALOGUE_TEST_DATABASE_URL` at a disposable PostgreSQL database for the commands below. Apply migrations before running tests. See the [local development setup](../../README.md#local-development).

| Change | Start here | Verify |
| --- | --- | --- |
| Stock rule | [Effective-time stock](../../apps/api/src/inventory/stock.ts), [Stock count commands](../../apps/api/src/stock-counts/save.ts) and [Stock purchase commands](../../apps/api/src/stock-purchases/save.ts) | `bun test apps/api/src/{stock-counts,stock-purchases,valuation,history}` |
| HTTP contract | [Stock count wire types and paths](../../shared/stock-counts.ts), [input validation](../../apps/api/src/stock-counts/input.ts) and [browser calls](../../apps/web/src/stock-counts/api.ts) | `bun test apps/web/src/stock-counts apps/api/src/stock-counts` |
| Route | [Hono route mounts](../../apps/api/src/app.ts), the feature's `routes.ts` or [TanStack Router files](../../apps/web/src/routes) | `bun test apps/api/src/auth/access.test.ts apps/web/src/stock-counts apps/web/src/stock-purchases` |
| Migration | [Drizzle schema](../../apps/api/src/db/schema.ts) and [migrations](../../apps/api/drizzle). Generate with `bun run db:generate --name=<name>`. | `bun run check:generated && bun run db:migrate && bun test apps/api/src` with `DATABASE_URL` also pointing at the disposable database |

Use `@klokkylen/contracts/<feature>` across workspaces. Use short relative imports within a feature and `~/` for intentional dependencies between web features. Keep URLs, query options and mutations with the feature that uses them. Follow the surrounding TypeScript style for edits and run `bun run typecheck` and `git diff --check` before handoff. Match Swedish UI terms to the glossary.

The Drizzle check regenerates against a temporary copy of the migrations. TanStack Router generates the route tree from `apps/web/src/routes` during dev, build, and type checking. Commit the regenerated `apps/web/src/routeTree.gen.ts` with route changes. The web workflow checks it for drift.

See [inventory verification](inventory-verification.md) for reproduced behaviour that needs a product decision.

See the [inventory database migration runbook](inventory-database-migration.md) for the staged rollout, reconciliation and rollback steps.
