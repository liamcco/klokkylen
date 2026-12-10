# Inventory verification

These PostgreSQL tests verify how inventory saves behave across retries and when effective times come from a device clock.

| Scenario | Reproducing test and observed result | Remaining work |
| --- | --- | --- |
| A create request commits and its response is lost | Stock purchase creation, stock count creation and draft finish, and grouped liquor actions persist the result with an `Idempotency-Key` UUID in the same transaction. The same account, operation, and payload get the original response. Reusing a key with different data returns `409`. | The web client keeps a pending key in tab session storage by request fingerprint until it receives a response that resolves the attempt. Repeating the same payload after success uses a fresh key. API callers that omit the header retain the original create behaviour. |
| A device clock is ahead | `a client clock ahead of PostgreSQL saves a future count which does not yet affect current stock`. Inventeringar och inköp shows the saved Inventering immediately. Availability keeps using the previous observation until the effective time. | Decide which future effective times should be accepted and the tolerance for device skew. Apply the same rule to Nollinventering and saving so the preview and commit use the same time. |

Run the reproductions with `CATALOGUE_TEST_DATABASE_URL` set to a disposable, migrated PostgreSQL database and `bun test apps/api/src/stock-counts apps/api/src/stock-purchases`. The tests assert the current results so unrelated failures cannot be mistaken for evidence of either behaviour.
