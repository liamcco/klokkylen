# Klokkylen

Klokkylen is a project to track what’s in the fridge at Klok. It’s intended to integrate with CSK Hub alongside CSK Bookie.

## Local development

Install [Bun](https://bun.sh/) and Docker with Compose. From the repository root:

```sh
bun install --frozen-lockfile
cp .env.example .env
bun run dev
```

`bun run dev` starts PostgreSQL on `127.0.0.1:5547`, waits for it to become healthy, applies Drizzle migrations, and starts the Hono API and Vite client. It reads the database URL from `.env`. Open <http://127.0.0.1:5173>. The page checks `/api/health` through Vite's proxy. The API listens on `127.0.0.1:3000` by default.

Stop the API and web dev servers with Ctrl+C. To stop PostgreSQL and keep its data, run `docker compose -f deploy/compose.dev.yaml down`.

The web app uses shadcn/ui with the Base UI Luma style. To add a component, run `bunx shadcn@latest add <component> --cwd apps/web`. Shared components live in `apps/web/src/shared/ui`.

Update `apps/api/src/db/schema.ts` and run `bun run db:generate --name=<migration-name>` to generate a migration. Check it with `bun run db:check` and apply it with `bun run db:migrate`. Migrations use `DATABASE_URL` from the environment or the local `.env` file.

Open **Product catalogue** from the home page or go to `/admin/products`. During development, catalogue access is open while CSK Hub sign-in and admin authorization are deferred. Price corrections record the prior amount and date, the reason, and the save time. The actor is recorded as unknown during open access.

To run the catalogue integration tests, apply the migrations to a disposable PostgreSQL database with `DATABASE_URL` pointing at it, then run `CATALOGUE_TEST_DATABASE_URL=<test-database-url> bun test`. The tests write sample products.

## Vercel preview

Link the Vercel project to the repository root. Configure `DATABASE_URL` in Vercel's Preview environment with a PostgreSQL database dedicated to Klokkylen development. Apply migrations from a shell with that database's connection string in `DATABASE_URL` before deploying. Push a feature branch to trigger a Preview deployment. Its `/api/health` endpoint should return `200` and `{"status":"ready"}`. The Vercel configuration disables automatic deployments from `main`.

For CSK-managed hosting, `bun run build` produces `apps/api/dist/main.js` and `apps/web/dist/`. Run the API with Bun and serve the web build from the same origin, forwarding `/api/*` to the API. Supply `DATABASE_URL` for the dedicated Klokkylen PostgreSQL database and apply migrations before starting the API. See [ADR 0001](docs/adr/0001-follow-bookie-stack-on-csk-hosting.md).
