# 1. Follow Bookie's stack on CSK-managed hosting

Date: 2026-12-06

## Status

Accepted

## Context

Klokkylen will integrate with CSK Hub alongside CSK Bookie. CSK apps are easier to hand over between maintainers when they share a stack and a deployment pattern. Klokkylen stores financial records (shipments, receipts, inventory values) that the club needs to keep and be able to restore.

## Decision

- Build Klokkylen with CSK Bookie's conventions: a Hono API, a React and Vite client with TanStack Router and Query, Drizzle with PostgreSQL, and CSK Hub sign-in through OIDC.
- Run production on CSK-managed infrastructure, following Bookie's deployment pattern, with a dedicated Klokkylen PostgreSQL database and its own HTTPS origin.
- Development may run on Vercel. That doesn't change the production target.

## Consequences

- Maintainers who know Bookie can work on Klokkylen without learning a new stack.
- The club controls where its financial records live and how they're backed up.
- Before production, GUD must confirm the host and who owns backups.
- Development on Vercel must not depend on Vercel-only services for anything production needs.
