# Inventory verification

Use a disposable, freshly migrated PostgreSQL database for database tests. Set `CATALOGUE_TEST_DATABASE_URL` and run `bun run test:db`.

- Record writes accept an `Idempotency-Key` UUID. The same account, operation, and payload get the original response for 24 hours. Reusing an active key with another payload returns `409`. The key and result are committed in the same inventory transaction as the write. API callers may omit the header.
- The web client keeps a pending key by request fingerprint until it receives a response that resolves the attempt. Repeating a successful command uses a fresh key.
- Stock record time comes from PostgreSQL after taking the inventory lock. A device lead of up to five minutes is clamped to the recorded time. Larger leads are rejected. Price records use midnight in Oslo on the selected effective date and have a separate recorded time.

For browser regressions, start the web app and API against a disposable database and sign in as an admin. From the repository root, attach `playwright-cli` to that browser session or open the local app in a new session and sign in there. Run `playwright-cli run-code "$(cat apps/web/browser-tests/new-waste.js)"` and `playwright-cli run-code "$(cat apps/web/browser-tests/redo-records.js)"`. The redo check creates and voids records in that database.
