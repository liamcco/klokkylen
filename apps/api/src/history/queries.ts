import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { historyEventKinds, historyEventLabels, type DatedHistoryEvent, type HistoryEventFilters, type HistoryEventPage, type HistoryRange, type InventoryHistory } from "@klokkylen/contracts/history";
import { cataloguePriceBasis } from "../catalogue/pricing";
import { stockAndValueAt } from "../valuation/queries";
import { estimatedProfitBetween } from "./profit";

const events = sql`
  select arrived_at as at, 'stock-purchase' as kind, id, null::uuid as product_id from klokkylen.stock_purchases
  union all
  select counted_at, 'stock-count', id, null from klokkylen.stock_counts
  union all
  select effective_date::timestamp at time zone 'Europe/Oslo', 'price', id, product_id
  from klokkylen.selling_prices price
  where exists (select 1 from klokkylen.products product where product.id = price.product_id and price.price_basis = ${cataloguePriceBasis(sql`product.kind`)})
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
      from (${events}) event cross join clock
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

export type EventCursor = { at: string; kind: DatedHistoryEvent["kind"]; id: string };
const pageSize = 25;

function cursorFor({ at, kind, id }: DatedHistoryEvent) {
  return [at, kind, id].join(",");
}

export async function historyEvents(db: PostgresJsDatabase, range: HistoryRange, {
  at, older, newer, liquorOnly, kind, productId, from, through, q,
}: HistoryEventFilters & { at?: string; older?: EventCursor; newer?: EventCursor; liquorOnly?: boolean }): Promise<HistoryEventPage> {
  const cursor = older ?? newer;
  const direction = newer ? sql`asc` : sql`desc`;
  // Include kind and ID so simultaneous events can span multiple pages.
  const edge = cursor ? sql`where (event.at, event.kind, event.id) ${newer ? sql`>` : sql`<`}
    (${cursor.at}::timestamptz, ${cursor.kind}, ${cursor.id}::uuid)` : sql``;
  const liquorFilter = liquorOnly ? sql`and (
    event.kind in ('bottle-open', 'bottle-empty')
    or (event.kind = 'price' and product.kind = 'liquor')
    or (event.kind = 'stock-purchase' and exists (
      select 1 from klokkylen.stock_purchase_lines line
      join klokkylen.products product on product.id = line.product_id
      where line.stock_purchase_id = event.id and product.kind = 'liquor'
    ))
  )` : sql``;
  const productFilter = productId ? sql`and (
    event.product_id = ${productId}::uuid
    or (event.kind = 'stock-purchase' and exists (
      select 1 from klokkylen.stock_purchase_lines line
      where line.stock_purchase_id = event.id and line.product_id = ${productId}::uuid
    ))
    or (event.kind = 'stock-count' and exists (
      select 1 from klokkylen.stock_count_items item
      where item.count_id = event.id and item.product_id = ${productId}::uuid
    ))
  )` : sql``;
  const matchingKinds = q ? historyEventKinds.filter((kind) =>
    historyEventLabels[kind].toLocaleLowerCase("sv-SE").includes(q.toLocaleLowerCase("sv-SE"))) : [];
  const rows = await db.execute<DatedHistoryEvent & { position: number; total: number }>(sql`
    with candidates as (
      select event.*, product.name as "productName", case event.kind
        when 'stock-purchase' then (select actor_name from klokkylen.stock_purchases where id = event.id)
        when 'stock-count' then (select actor_name from klokkylen.stock_counts where id = event.id)
        when 'price' then (select actor_name from klokkylen.selling_prices where id = event.id)
        when 'bottle-arrival' then (select actor_name from klokkylen.liquor_bottles where id = event.id)
        else (
          select coalesce(audit.recorded_by, audit.actor_name) from klokkylen.liquor_bottle_history audit
          where audit.bottle_id = event.id and case event.kind
            when 'bottle-open' then audit.action = 'open'
            when 'bottle-empty' then audit.action in ('empty', 'correct-emptying')
            when 'bottle-open-reversed' then audit.action = 'reverse-opening'
              and (audit.previous->>'openedAt')::timestamptz = event.at
            when 'bottle-empty-restored' then audit.action = 'restore'
              and (audit.previous->>'emptiedAt')::timestamptz = event.at
            else false end
          order by audit.revision desc limit 1
        )
      end as "actorName"
      from (${events}) event
      left join klokkylen.products product on product.id = event.product_id
      where event.at <= statement_timestamp()
        ${at ? sql`and event.at = ${at}::timestamptz`
          : sql`and event.at >= coalesce(${rangeStart(range)}, '-infinity')`}
        ${liquorFilter}
        ${productFilter}
        ${kind ? sql`and event.kind = ${kind}` : sql``}
        ${from ? sql`and event.at >= (${from}::date::timestamp at time zone 'Europe/Oslo')` : sql``}
        ${through ? sql`and event.at < ((${through}::date + 1)::timestamp at time zone 'Europe/Oslo')` : sql``}
    ), ranked as (
      select event.*,
        row_number() over (order by event.at desc, event.kind desc, event.id desc)::int as position,
        count(*) over ()::int as total
      from candidates event
      ${q ? sql`where strpos(lower(event."productName"), lower(${q})) > 0
        or strpos(lower(event."actorName"), lower(${q})) > 0
        or event.kind = any(array[${sql.join(matchingKinds.map((kind) => sql`${kind}`), sql`, `)}]::text[])
        or (event.kind = 'stock-count' and exists (
          select 1 from klokkylen.stock_count_items item
          join klokkylen.products product on product.id = item.product_id
          where item.count_id = event.id and strpos(lower(product.name), lower(${q})) > 0
        ))
        or (event.kind = 'stock-purchase' and exists (
          select 1 from klokkylen.stock_purchase_lines line
          join klokkylen.products product on product.id = line.product_id
          where line.stock_purchase_id = event.id and strpos(lower(product.name), lower(${q})) > 0
        ))` : sql``}
    )
    select to_jsonb(event.at) as at, event.kind, event.id, event.product_id as "productId",
      event."productName", event."actorName", event.position, event.total
    from ranked event
    ${edge}
    order by event.at ${direction}, event.kind ${direction}, event.id ${direction}
    limit ${pageSize}
  `);
  const page = rows.slice(0, pageSize);
  if (newer) page.reverse();
  const first = page[0];
  const last = page.at(-1);
  return {
    events: page.map(({ position, total, ...event }) => event),
    ...(first && { position: first.position, total: first.total }),
    ...(first && first.position > 1 && { newer: cursorFor(first) }),
    ...(last && last.position < last.total && { older: cursorFor(last) }),
  };
}
