# Inventory database migration

## What changes

| Migration | Database changes and reason |
| --- | --- |
| `20261209112310_expand-inventory-evidence` | Adds `selling_prices.price_basis` with its own enum for prices per container or per equivalent shot. Adds bottle origin and an ID for a removed purchase line. Adds the original resolution quantity and a supersession timestamp and source to empty reports. Adds actor-name snapshots on attributed records and declares existing purchase and bottle audit JSON to be version 1. Compatibility triggers populate these fields when the prior API writes, including capturing a bottle's line ID before a receipt correction deletes the line. |
| `20261209112411_backfill-and-validate-inventory-evidence` | Backfills pricing, bottle origin, resolution quantities and available actor names. Makes pricing basis and bottle origin required. Adds uniqueness on product, pricing basis and effective date and enforces that every live bottle-to-line reference matches both the purchase and the product. Enforces that resolving and superseding count references identify the observation for the same product. Updates pending-report uniqueness to exclude superseded reports and checks that each supersession has one source. Replaces the old shelf check with an explicit 0% ABV requirement. Validates the new foreign keys, evidence checks and audit version checks. |

The legacy price basis stays populated during the transition. The price mapping uses the current catalogue meanings of a container and an equivalent shot. A future sale unit can be introduced once its commercial semantics are agreed.

## Inventory rules

- Stock count ordering is by effective time, then recorded time, then count ID. A later save wins a tie on effective time. A purchase arriving at the same instant as a count is included in that observation's reconciliation. The PostgreSQL clock governs current stock, valuation and the end of the history range. Future-effective counts are accepted and begin contributing to stock at their effective time.
- An opening cost is a retroactive estimate for starting stock. With a backdated count, a cost already recorded on another observation remains the fallback for earlier stock. There is one opening cost per drink. Once a purchase is effective, unit acquisition cost uses that latest purchase's total net line amount for the drink divided by the total units on those lines. Purchases at the same effective time are ordered by saved time and ID. Liquor uses each bottle's recorded cost, including its share of the purchase line.
- Posted SEK amounts are whole öre. Acquisition cost can contain fractional öre and is calculated with PostgreSQL numeric. SEK display formats calculated values to the nearest öre. The liquor selling estimate uses the existing fixed equivalent-shot price of 20 SEK and rounds the aggregate estimate to whole öre. Inferred margin is a stock-derived estimate. Actual revenue and ChoirPoints belong to their own accounting records and units.
- New receipts derive the line sum from each net amount and its line pant. Historical header pant, return pant and the recorded receipt total are visible separately because header and line values can describe the same charge. The line sum and valuations use their own established inputs.
- A regular count with an effective timestamp later than a pending empty report supersedes it when saved. A purchase supersedes it when the write increases the currently expected stock. The source column identifies the reason and links to the count observation or purchase. A direct decision retains the quantity it was based on, including when the count is corrected later. Reports removed by previous releases have no row to recover.
- An opening liquor bottle is linked by its opening-stock recording time during backfill. Other non-purchase bottles came from a stock count. A previously detached bottle still retains its purchase ID. The former line ID is available when captured by the new trigger.
- Historical actor text takes precedence where recorded. For existing accounts the backfill captures the display name available at migration time. Each new record snapshots the name at write time and retains the account FK. Accounts continue to be keyed by verified issuer and subject.

## Rehearsal and cutover

1. Restore a backup to a disposable PostgreSQL instance. Record expected stock and both valuations at a fixed instant. Run the fingerprint query before and after the migration with writes frozen, using `psql -XqAt -v ON_ERROR_STOP=1 -f scripts/inventory-migration-fingerprints.sql` against the restored database. It compares row counts and original fields, including IDs, corrections, session ownership and receipt references. Check any differences against approved data corrections before proceeding. Reconcile any receipt files and references managed outside the database using the release's receipt store.
2. Before backfill, check the queries below on the restored copy. Verify unknown ABV against product data and correct the record or shelf. Reconcile broken links from the underlying inventory records before validating the constraints. Take the baseline fingerprints after any required corrections.
3. Apply the expand migration with a migration bundle ending at `20261209112310_expand-inventory-evidence`. The running release can use this schema while the triggers capture new evidence. Drizzle applies all pending migrations from its configured `out` directory. For this stage, point a temporary Drizzle config at the existing migrations through the expand migration.
4. Take a rollback backup, quiesce and drain stock and catalogue writes, then apply the full migration bundle. Deploy the updated API and web client together. Check the restored-copy comparison and confirm that prices, count decisions and stock availability agree at the same time. Resume writes once the updated release is the sole writer to Klokkylen's PostgreSQL database.
5. Before writes resume, the prior application can be put back against the expanded schema. After new-release writes begin, roll forward with a compatible application on the same database. For a backup restore, keep writers paused and reconcile every write since the backup before resuming. The prior API treats a retained superseded report as pending and can delete it, so it must stay out of service after the switch.

```sql
SELECT id, name, alcohol_by_volume
FROM klokkylen.products
WHERE shelf = 'alcohol-free' AND alcohol_by_volume IS DISTINCT FROM 0;

SELECT bottle.id, bottle.stock_purchase_id, bottle.product_id, bottle.stock_purchase_line_id
FROM klokkylen.liquor_bottles bottle
LEFT JOIN klokkylen.stock_purchase_lines line
  ON (line.id, line.stock_purchase_id, line.product_id)
   = (bottle.stock_purchase_line_id, bottle.stock_purchase_id, bottle.product_id)
WHERE bottle.stock_purchase_line_id IS NOT NULL AND line.id IS NULL;

SELECT report.id, report.count_id, report.product_id
FROM klokkylen.empty_reports report
LEFT JOIN klokkylen.stock_count_items item
  ON (item.count_id, item.product_id) = (report.count_id, report.product_id)
WHERE report.count_id IS NOT NULL AND item.count_id IS NULL;
```

If a later release transfers ownership to Hub, rehearse authoritative account mapping by verified identity, retain unmapped historical actors and expire sessions at cutover. Freeze stock writes, export and reconcile inventory, take a final physical count, then enable Hub as the sole writer. The rollback point is before the first Hub sale. After that point, reconcile Hub's committed sales and stock movements before allowing Klokkylen to write again.
