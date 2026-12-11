# Stock is a posted ledger, and mistakes are voided rather than corrected

Stock used to be recalculated on every read from the last stock count plus later arrivals, and any saved record could be corrected in place, restating all later history. Reads got slower as history grew, there was no place for a recorded sale, and corrections needed revision snapshots and audit tables. We replaced this with a ledger: saving a record posts append-only stock movements carrying a running balance and cost, and the current balance is cached per drink. Saved records are immutable. A mistake is fixed by voiding the record, which reverses its movements, and entering it again. A stock count asserts the quantity found, so when earlier history changes the count's movement is recalculated and the balance after the count stays as counted. Re-posting a drink therefore stops at its next count.

## Considered options

- **Keep the derived model and optimise its queries.** This was rejected because it still offers no place for a recorded sale, which Hub checkout needs.
- **Period close.** Real inventory systems lock everything before a signed-off stocktake. Klokkylen's stock is small and the count anchor already limits how far a backdated record or void can reach, so there is no period close. It can be added later without changing the ledger.

## Consequences

- The data from before the rebuild was discarded. The schema starts from a single new initial migration.
- Liquor moves in millilitres per bottle: a purchase posts the bottle's full volume at its own cost, and counts estimate how full each bottle is. This prepares for selling shots through Hub.
- Balances may go negative. They are flagged and the next stock count corrects them.
