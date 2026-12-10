import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { type HistoryRange, type InventoryHistory } from "@klokkylen/contracts/history";
import { stockAndValueAt } from "../valuation/queries";
import { effectiveEvents } from "./event-sources";
import { estimatedProfitBetween } from "./profit";

function rangeStart(range: HistoryRange) {
  if (range === "all") return sql`null::timestamptz`;
  const hours = range === "24h" ? 24 : Number(range) * 24;
  return sql`statement_timestamp() - ${hours} * interval '1 hour'`;
}

export async function inventoryHistory(db: PostgresJsDatabase, range: HistoryRange): Promise<InventoryHistory> {
  const [history] = await db.execute<InventoryHistory>(sql`
    with clock as (
      select statement_timestamp() as ends_at
    ), dated_events as (
      select distinct at
      from (${effectiveEvents}) event cross join clock
      where at <= clock.ends_at and at >= coalesce(${rangeStart(range)}, '-infinity')
    ), bounds as (
      select coalesce(${rangeStart(range)},
        (select min(at) - interval '1 hour' from dated_events), ends_at - interval '24 hours') as starts_at, ends_at
      from clock
    ), times as (
      select at from dated_events
      union select starts_at from bounds
      union select ends_at from bounds
    ), points as (
      select times.at, dated_events.at is not null as "hasEvent",
        inventory."knownPurchaseValueMinor", inventory."sellingValueMinor",
        inventory."unknownCostUnits", inventory."unknownCostBottles",
        inventory."sellableUnits", inventory."presentLiquorBottles", inventory.inventory
      from times
      left join dated_events using (at)
      cross join lateral (${stockAndValueAt(sql`times.at`)}) inventory
    )
    select to_jsonb(starts_at) as "from", to_jsonb(ends_at) as through,
      (select jsonb_agg(to_jsonb(points) order by at) from points) as points,
      (${estimatedProfitBetween(sql`bounds.starts_at`, sql`bounds.ends_at`)}) as "estimatedProfit"
    from bounds
  `);
  if (!history) throw new Error("History query returned no record.");
  return history;
}
