# Domain docs

Klokkylen uses a single-context layout. Read the root `GLOSSARY.md` and the decisions in `docs/adr/` relevant to the work before exploring or proposing changes. Proceed with the sources that exist.

Use the glossary's terms in code, tests, tickets, and proposals. When a missing term reflects a real gap, raise it during domain modeling. If a proposal conflicts with an existing ADR, name the decision and explain why it may need revisiting.

Record agreed terminology in `GLOSSARY.md`. Add an ADR under `docs/adr/` when an architectural decision merits a record.

## Inventory flows

Stock count, Stock purchase, Empty report resolution, and Liquor own their records and use the [inventory transaction](../../apps/api/src/inventory/transaction.ts) for writes that affect stock. Expected stock, the Fridge, valuation and the Count review read unit-drink balances from the stock ledger.

On the [stock ledger](../../apps/api/src/ledger/index.ts), a backdated record re-posts the later movements of the drinks it touches, and a void (`POST /api/records/:id/void`, reason required) removes the record's movements and re-posts from its effective time. Re-posting stops at the first movement that recalculates exactly as stored. Each kind's movement rule lives in `ledger/rules.ts`. A record dated more than 7 days before it is recorded needs a backdating reason.
A Stock count posts counted − balance just before. At the same effective time Inköp sorts first, then counts and other stock movements follow recorded order. A surplus is valued at the known average cost, else the line's stored fallback (Opening stock cost or Förvalt inköpspris at save), else 0 and flagged. A unit cost of zero from a purchase or an explicit count cost is known. A full count must resolve its Zero check for unit drinks and each present or negative-balance bottle. Counts are fixed by voiding and entering again.

Liquor is on the ledger in ml: each bottle on an Inköp line posts its volume at its own cost per ml, and a liquor product's balance is the sum of its bottles' remaining ml. **Töm** (`bottle-emptying`) posts minus the bottle's remaining ml; **Öppna** (`bottle-opening`) posts nothing and only sets the opened status. A count sets each bottle to the observed fill in ml, and a found bottle enters stock with the catalogue's Förvalt inköpspris per bottle. Svinn and Representation specify a bottle and an amount in cl, then post the outgoing ml at that bottle's cost. A bottle's opened time comes from the first outflow, explicit opening or discovery with a partial fill. Voiding or backdating a record updates the bottle's volume and opened time through ledger replay.

Acquire the inventory transaction lock before taking row locks or reading facts used to validate, reconcile or audit a write. Keep the reads and the write in that transaction. This includes corrections, voids, and catalogue changes that affect existing stock, prices or fridge visibility. Keep a submitted effective time separate from the time PostgreSQL records the command after lock acquisition. Reads that assemble multiple statements into one detail use a repeatable-read snapshot.

Selling prices are `price` records (voidable, posting no movements, saved by `ledger/prices.ts`); [catalogue pricing](../../apps/api/src/catalogue/pricing.ts) selects the latest saved, non-voided one by calendar date in Oslo. Händelser uses midnight in Oslo on that date as the record’s effective time. Liquor prices are per shot (`pour_ml`, default 40). The catalogue's **Förvalt inköpspris** is a per-unit default for receipt entry, excluding pant. Actual acquisition costs come from the latest applicable Stock purchase, with an opening-cost fallback for unit drinks, or the individual bottle cost for Liquor. The [Fridge](../../apps/api/src/fridge/drinks.ts) combines expected stock with a pending Empty report to show member availability. Resolving the report saves a partial Stock count of that drink (zero or the quantity found, no review step), voided or redone like any count.

[Inventory valuation](../../apps/api/src/valuation/queries.ts) uses posted balances at the selected time. The **Burkar och flaskor** view covers drinks sold by the can or bottle. Liquor value uses each present bottle's remaining ml at its own cost per ml (bottle cost ÷ volume). Selling value uses the configured Shot size and the applicable price per Shot, which defaults to 20 SEK. The top-level selling value covers unit drinks. [Inventory history](../../apps/api/src/history/inventory.ts) rolls ledger changes up to Oslo day closes in a single query. The 24-hour view keeps intraday points. [Estimated profit](../../apps/api/src/history/profit.ts) reports stock count shortfalls as unrecorded sales. Each shortfall uses the selling price in effect at the count and the cost posted on the movement: a moving average for unit drinks and the individual bottle cost per ml for liquor. Händelser lists saved and voided records by effective time and retains movements at the time a record was voided.

## Demo data and migrations

The schema starts with one initial migration. On an empty migrated database, `DEMO_DATABASE_URL=... bun run db:seed:demo` creates sample records through the ledger posting services, including voids, backdated records, liquor fills and shopping levels. Use a disposable database; the seed refuses existing inventory.

## Change map

Point `CATALOGUE_TEST_DATABASE_URL` at a disposable PostgreSQL database for the commands below. Apply migrations before running tests. See the [local development setup](../../README.md#local-development).

| Change | Start here | Verify |
| --- | --- | --- |
| Stock rule | [Stock ledger posting](../../apps/api/src/ledger/index.ts), [posting rules](../../apps/api/src/ledger/rules.ts), [Stock count commands](../../apps/api/src/stock-counts/save.ts) and [Stock purchase commands](../../apps/api/src/stock-purchases/save.ts) | `bun test apps/api/src/{ledger,stock-counts,stock-purchases,valuation,history}` |
| HTTP contract | Wire types and paths ([Stock count](../../shared/stock-counts.ts), [Inköp](../../shared/stock-purchases.ts)), shared parsers and response checks ([Stock count](../../shared/stock-count-wire.ts), [Inköp](../../shared/stock-purchase-wire.ts)) and browser calls ([Stock count](../../apps/web/src/stock-counts/api.ts), [Inköp](../../apps/web/src/stock-purchases/api.ts)) | `bun test apps/web/src/{stock-counts,stock-purchases} apps/api/src/{stock-counts,stock-purchases}` |
| Route | [Hono route mounts](../../apps/api/src/app.ts), the feature's `routes.ts` or [TanStack Router files](../../apps/web/src/routes) | `bun test apps/api/src/auth/access.test.ts apps/web/src/stock-counts apps/web/src/stock-purchases` |
| Migration | [Drizzle schema](../../apps/api/src/db/schema.ts) and [migrations](../../apps/api/drizzle). Generate with `bun run db:generate --name=<name>`. | `bun run check:generated && bun run db:migrate && bun run test:db apps/api/src` with `DATABASE_URL` also pointing at the disposable database |

Use `@klokkylen/contracts/<feature>` across workspaces. Use short relative imports within a feature and `~/` for intentional dependencies between web features. Keep URLs, query options and mutations with the feature that uses them. Follow the surrounding TypeScript style for edits and run `bun run typecheck` and `git diff --check` before handoff. Match Swedish UI terms to the glossary.

The Drizzle check regenerates against a temporary copy of the migrations. TanStack Router generates the route tree from `apps/web/src/routes` during dev, build, and type checking. Commit the regenerated `apps/web/src/routeTree.gen.ts` with route changes. The web workflow checks it for drift.

See [inventory verification](inventory-verification.md) for retry behaviour, effective-time rules and browser checks.
