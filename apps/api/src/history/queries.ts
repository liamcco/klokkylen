import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { HistoryRange, InventoryHistory } from "../../../../shared/history";
import { stockAndValueAt } from "../valuation/queries";

export async function inventoryHistory(db: PostgresJsDatabase, range: HistoryRange): Promise<InventoryHistory> {
  const days = range === "all" ? null : Number(range);
  const [history] = await db.execute<InventoryHistory>(sql`
    with events as (
      select arrived_at as at, 'shipment' as kind, id, null::uuid as product_id from klokkylen.shipments
      union all
      select counted_at, 'stock-count', id, null from klokkylen.stock_counts
      union all
      select effective_date::timestamp at time zone 'Europe/Oslo', 'price', id, product_id
      from klokkylen.selling_prices
      union all
      select action.at, action.kind, bottle.id, bottle.product_id
      from klokkylen.liquor_bottles bottle
      cross join lateral (values
        (case when bottle.shipment_id is null then bottle.arrived_at end, 'bottle-arrival'),
        (case when bottle.shipment_id is not null or bottle.opened_at <> bottle.arrived_at then bottle.opened_at end, 'bottle-open'),
        (bottle.emptied_at, 'bottle-empty')
      ) action(at, kind)
      where bottle.removed_at is null and action.at is not null
      union all
      select distinct correction.at, correction.kind, bottle.id, bottle.product_id
      from klokkylen.liquor_bottle_history audit
      join klokkylen.liquor_bottles bottle on bottle.id = audit.bottle_id
      cross join lateral (values
        (audit.action = 'reverse-opening', (audit.previous->>'openedAt')::timestamptz, 'bottle-open-reversed'),
        (audit.action = 'restore', (audit.previous->>'emptiedAt')::timestamptz, 'bottle-empty-restored')
      ) correction(applies, at, kind)
      where correction.applies and correction.at is not null
    ), clock as (
      select ${new Date().toISOString()}::timestamptz as ends_at
    ), bounds as (
      select coalesce(clock.ends_at - ${days}::integer * interval '24 hours',
        min(events.at) - interval '1 hour', clock.ends_at - interval '24 hours') as starts_at,
        clock.ends_at
      from clock left join events on events.at <= clock.ends_at
      group by clock.ends_at
    ), dated_events as (
      select event.at, jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'kind', event.kind, 'id', event.id, 'productId', product.id, 'productName', product.name
      )) order by event.kind, product.name, event.id) as events
      from events event
      cross join bounds
      left join klokkylen.products product on product.id = event.product_id
      where event.at between bounds.starts_at and bounds.ends_at
      group by event.at
    ), times as (
      select at from dated_events
      union select starts_at from bounds
      union select ends_at from bounds
    ), points as (
      select times.at, coalesce(dated_events.events, '[]') as events,
        inventory."knownPurchaseValueMinor", inventory."sellingValueMinor",
        inventory."unknownCostUnits", inventory."unknownCostBottles",
        inventory."sellableUnits", inventory."presentLiquorBottles"
      from times
      left join dated_events using (at)
      cross join lateral (${stockAndValueAt(sql`times.at`)}) inventory
    )
    select to_jsonb(starts_at) as "from", to_jsonb(ends_at) as through,
      (select jsonb_agg(to_jsonb(points) order by at) from points) as points
    from bounds
  `);
  if (!history) throw new Error("History query returned no record.");
  return history;
}
