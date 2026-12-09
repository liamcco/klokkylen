import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { DatedHistoryEvent, HistoryEventPage, HistoryRange, InventoryHistory } from "@klokkylen/contracts/history";
import { stockAndValueAt } from "../valuation/queries";
import { estimatedProfitBetween } from "./profit";

const events = sql`
  select arrived_at as at, 'stock-purchase' as kind, id, null::uuid as product_id from klokkylen.stock_purchases
  union all
  select counted_at, 'stock-count', id, null from klokkylen.stock_counts
  union all
  select effective_date::timestamp at time zone 'Europe/Oslo', 'price', id, product_id
  from klokkylen.selling_prices price
  where exists (select 1 from klokkylen.products product where product.id = price.product_id and product.kind = price.basis)
  union all
  select action.at, action.kind, bottle.id, bottle.product_id
  from klokkylen.liquor_bottles bottle
  cross join lateral (values
    (case when bottle.stock_purchase_id is null then bottle.arrived_at end, 'bottle-arrival'),
    (case when bottle.stock_purchase_id is not null or bottle.opened_at <> bottle.arrived_at then bottle.opened_at end, 'bottle-open'),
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
`;

function rangeStart(range: HistoryRange, through: Date) {
  return range === "all" ? null : new Date(through.valueOf() - Number(range) * 86_400_000).toISOString();
}

export async function inventoryHistory(db: PostgresJsDatabase, range: HistoryRange): Promise<InventoryHistory> {
  const through = new Date();
  const [history] = await db.execute<InventoryHistory>(sql`
    with clock as (
      select ${through.toISOString()}::timestamptz as ends_at
    ), dated_events as (
      select distinct at
      from (${events}) event cross join clock
      where at <= clock.ends_at and at >= coalesce(${rangeStart(range, through)}::timestamptz, '-infinity')
    ), bounds as (
      select coalesce(${rangeStart(range, through)}::timestamptz,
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

export type EventCursor = { at: string; kind: DatedHistoryEvent["kind"]; id: string };
const pageSize = 25;

function cursorFor({ at, kind, id }: DatedHistoryEvent) {
  return [at, kind, id].join(",");
}

export async function historyEvents(db: PostgresJsDatabase, range: HistoryRange, {
  at, older, newer, liquorOnly,
}: { at?: string; older?: EventCursor; newer?: EventCursor; liquorOnly?: boolean }): Promise<HistoryEventPage> {
  const through = new Date();
  const cursor = older ?? newer;
  const direction = newer ? sql`asc` : sql`desc`;
  // Include kind and ID so simultaneous events can span multiple pages.
  const edge = cursor ? sql`and (event.at, event.kind, event.id) ${newer ? sql`>` : sql`<`}
    (${cursor.at}::timestamptz, ${cursor.kind}, ${cursor.id}::uuid)` : sql``;
  const liquorFilter = liquorOnly ? sql`and (
    event.kind in ('bottle-open', 'bottle-empty')
    or (event.kind = 'stock-purchase' and exists (
      select 1 from klokkylen.stock_purchase_lines line
      join klokkylen.products product on product.id = line.product_id
      where line.stock_purchase_id = event.id and product.kind = 'liquor'
    ))
  )` : sql``;
  const rows = await db.execute<DatedHistoryEvent>(sql`
    select to_jsonb(page.at) as at, page.kind, page.id,
      page.product_id as "productId", product.name as "productName", account.display_name as "actorName"
    from (
      select event.* from (${events}) event
      where event.at <= ${through.toISOString()}::timestamptz
        ${at ? sql`and event.at = ${at}::timestamptz`
          : sql`and event.at >= coalesce(${rangeStart(range, through)}::timestamptz, '-infinity')`}
        ${liquorFilter}
        ${edge}
      order by event.at ${direction}, event.kind ${direction}, event.id ${direction}
      limit ${pageSize + 1}
    ) page
    left join klokkylen.products product on product.id = page.product_id
    left join klokkylen.accounts account on account.id = case page.kind
      when 'stock-purchase' then (select account_id from klokkylen.stock_purchases where id = page.id)
      when 'stock-count' then (select account_id from klokkylen.stock_counts where id = page.id)
      when 'price' then (select account_id from klokkylen.selling_prices where id = page.id)
      when 'bottle-arrival' then (select account_id from klokkylen.liquor_bottles where id = page.id)
      else (
        select audit.account_id from klokkylen.liquor_bottle_history audit
        where audit.bottle_id = page.id and case page.kind
          when 'bottle-open' then audit.action = 'open'
          when 'bottle-empty' then audit.action in ('empty', 'correct-emptying')
          when 'bottle-open-reversed' then audit.action = 'reverse-opening'
            and (audit.previous->>'openedAt')::timestamptz = page.at
          when 'bottle-empty-restored' then audit.action = 'restore'
            and (audit.previous->>'emptiedAt')::timestamptz = page.at
          else false end
        order by audit.revision desc limit 1
      )
    end
    order by page.at ${direction}, page.kind ${direction}, page.id ${direction}
  `);
  const page = rows.slice(0, pageSize);
  if (newer) page.reverse();
  const first = page[0];
  const last = page.at(-1);
  return {
    events: page,
    ...(first && (older || (newer && rows.length > pageSize)) && { newer: cursorFor(first) }),
    ...(last && (newer || rows.length > pageSize) && { older: cursorFor(last) }),
  };
}
