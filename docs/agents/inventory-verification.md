# Inventory verification

These PostgreSQL tests record two behaviours that need a product decision before changing how inventory is saved.

| Scenario | Reproducing test and observed result | Remaining work |
| --- | --- | --- |
| A create request commits and its response is lost | `a lost create response followed by resubmission creates two count records` and `resubmitting a stock purchase after a lost response increases stock twice`. Both POSTs commit. Repeating a four-unit Inköp leaves eight units in stock. | Define the lifetime of a save attempt across reloads and sessions. Persist an operation ID and its result atomically with the write, reuse that ID for a retry and return the existing record. Separate intentional repeat purchases and counts from retries. |
| A device clock is ahead | `a client clock ahead of PostgreSQL saves a future count which does not yet affect current stock`. Inventeringar och inköp shows the saved Inventering immediately. Availability keeps using the previous observation until the effective time. | Decide which future effective times should be accepted and the tolerance for device skew. Apply the same rule to Nollinventering and saving so the preview and commit use the same time. |

Run the reproductions with `CATALOGUE_TEST_DATABASE_URL` set to a disposable, migrated PostgreSQL database and `bun test apps/api/src/stock-counts apps/api/src/stock-purchases`. The tests assert the current results so unrelated failures cannot be mistaken for evidence of either behaviour.
