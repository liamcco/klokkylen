# Klokkylen

Klokkylen is a project to track what’s in the fridge at Klok. It’s intended to integrate with CSK Hub alongside CSK Bookie.

## Local development

Install [Bun](https://bun.sh/) and Docker with Compose. From the repository root:

```sh
bun install --frozen-lockfile
cp .env.example .env
bun run dev
```

`bun run dev` starts PostgreSQL on `127.0.0.1:5547`, waits for it to become healthy, applies Drizzle migrations, and starts the Hono API and Vite client. It reads the database URL from `.env`. Open <http://127.0.0.1:5173>. The home page shows the drinks registered for the fridge. The API listens on `127.0.0.1:3000` by default.

Stop the API and web dev servers with Ctrl+C. To stop PostgreSQL and keep its data, run `docker compose -f deploy/compose.dev.yaml down`.

The web app uses shadcn/ui with the Base UI Luma style. To add a component, run `bunx shadcn@latest add <component> --cwd apps/web`. Shared components live in `apps/web/src/shared/ui`.

Update `apps/api/src/db/schema.ts` and run `bun run db:generate --name=<migration-name>` to generate a migration. Check it with `bun run db:check` and apply it with `bun run db:migrate`. Migrations use `DATABASE_URL` from the environment or the local `.env` file.

Open **Product catalogue** from the home page or go to `/admin/products`. During development, catalogue access is open while CSK Hub sign-in and admin authorization are deferred. Price corrections record the prior amount and date, the reason, and the save time. The actor is recorded as unknown during open access.

Open **Lagerposter** from the home page or go to `/admin/stock-records`. Choose **Ny inventering** or **Nytt inköp** to add a record. Open any record to see the details and make corrections within the 30-day window.

Open **Inventory** from the home page or go to `/admin/inventory` to see the current inventory value and historical charts.

Open **Liquor** from the home page or go to `/admin/liquor`. Record opening stock, use **Open** and **Empty** from the grouped counts, and find bottle history and corrections under **Bottles and corrections**. Shipments create unopened liquor bottles automatically. The development access model and audit attribution are the same as for the catalogue.

To run the inventory integration tests, apply the migrations to a disposable PostgreSQL database with `DATABASE_URL` pointing at it, then run `CATALOGUE_TEST_DATABASE_URL=<test-database-url> bun test`. The tests write sample inventory records.

### Demo inventory

After applying the migrations to an empty demo database, run:

```sh
DEMO_DATABASE_URL=postgres://user:password@localhost:5432/klokkylen_demo bun run db:seed:demo
```

The seed runs in one transaction and requires an empty Klokkylen database. It generates the last 365 completed days in Oslo time, with opening stock and one or two stock counts per full calendar month. Counts can uncover extra stock or have a saved correction after a recount. Sales range from quiet weeks to busier weeks and two Friday parties. Shipments refill only drinks that are low or sold out, with a delay that lets several drinks run low at once. The liquor selection focuses on snaps and punsch, with individual bottle openings, emptyings, and corrections.

The [demo catalogue](apps/api/src/db/demo-catalogue.ts) links to the Systembolaget and ICA listings checked on 7 December 2026. It includes image URLs from the alcoholic drinks' Systembolaget detail pages. The seed uses the listed prices as a snapshot across the year, adds SEK 2 to each can's purchase cost, and rounds the selling price up to the next whole krona when needed. ICA lists its prices with pant included. The seed assumes SEK 2 pant per ICA can and subtracts it to get the drink cost. Liquor is tracked by bottle with a purchase cost.

## Vercel deployments

The `klokkylen` Vercel project builds from the repository root. Pushes to `main` deploy to Vercel Production. Feature branches deploy to Preview. Each environment gets its own Neon PostgreSQL database and its own `DATABASE_URL`.

Apply committed migrations to the target database before deploying a change that needs them. From a checkout linked to the Vercel project, run the following for Production or change `production` to `preview` for Preview.

```sh
vercel env run -e production -- sh -ec 'test -n "$DATABASE_URL_UNPOOLED"; DATABASE_URL="$DATABASE_URL_UNPOOLED" bun run --cwd apps/api db:migrate'
```

Check `/api/health` on the deployed URL for HTTP `200` and `{"status":"ready"}`.

## CSK-managed hosting

`bun run build` produces `apps/api/dist/main.js` and `apps/web/dist/`. Run the API with Bun and serve the web build from the same origin, forwarding `/api/*` to the API. Supply `DATABASE_URL` for the dedicated Klokkylen PostgreSQL database and apply migrations before starting the API. See [ADR 0001](docs/adr/0001-follow-bookie-stack-on-csk-hosting.md).
