import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { historyEventKinds, historyEventLabels, type DatedHistoryEvent, type HistoryActorOption, type HistoryEventFilters, type HistoryEventPage, type HistoryRange, type InventoryHistory } from "@klokkylen/contracts/history";
import { cataloguePriceBasis } from "../catalogue/pricing";
import { stockAndValueAt } from "../valuation/queries";
import { estimatedProfitBetween } from "./profit";

const events = sql`
  select arrived_at as at, 'stock-purchase' as kind, id, null::uuid as product_id from klokkylen.stock_purchases
  union all
  select counted_at, 'stock-count', id, null from klokkylen.stock_counts where withdrawn_at is null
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

const eventActor = sql`
  left join klokkylen.stock_purchases purchase on event.kind = 'stock-purchase' and purchase.id = event.id
  left join klokkylen.stock_counts count on event.kind = 'stock-count' and count.id = event.id
  left join klokkylen.selling_prices price on event.kind = 'price' and price.id = event.id
  left join klokkylen.liquor_bottles bottle on event.kind = 'bottle-arrival' and bottle.id = event.id
  left join lateral (
    select audit.account_id, coalesce(audit.recorded_by, audit.actor_name) as actor_name
    from klokkylen.liquor_bottle_history audit
    where audit.bottle_id = event.id and case event.kind
      when 'bottle-open' then audit.action = 'open'
      when 'bottle-empty' then audit.action in ('empty', 'correct-emptying')
      when 'bottle-open-reversed' then audit.action = 'reverse-opening'
        and (audit.previous->>'openedAt')::timestamptz = event.at
      when 'bottle-empty-restored' then audit.action = 'restore'
        and (audit.previous->>'emptiedAt')::timestamptz = event.at
      else false end
    order by audit.revision desc limit 1
  ) audit on true
  cross join lateral (values (
    coalesce(purchase.account_id, count.account_id, price.account_id, bottle.account_id, audit.account_id),
    coalesce(purchase.actor_name, count.actor_name, price.actor_name, bottle.actor_name, audit.actor_name)
  )) actor(account_id, name)
`;

export async function historyActors(db: PostgresJsDatabase): Promise<HistoryActorOption[]> {
  const rows = await db.execute<HistoryActorOption>(sql`
    with actors as (
      select distinct actor.account_id, actor.name
      from (${events}) event
      ${eventActor}
      where actor.account_id is not null or nullif(btrim(actor.name), '') is not null
    )
    select account.id::text as value,
      coalesce(nullif(btrim(account.display_name), ''), max(nullif(btrim(actor.name), '')), 'Admin') as label
    from klokkylen.accounts account
    left join actors actor on actor.account_id = account.id
    where account.has_admin_history or actor.account_id is not null
    group by account.id
    union all
    select 'name:' || name as value, name as label from actors where account_id is null
  `);
  return rows.sort((a, b) => a.label.localeCompare(b.label, "sv-SE"));
}

export async function historyEvents(db: PostgresJsDatabase, range: HistoryRange, {
  at, older, newer, liquorOnly, kind, productId, by = [], actions = [], products = [], tags = [], from, through, q,
}: HistoryEventFilters & { at?: string; older?: EventCursor; newer?: EventCursor; liquorOnly?: boolean }): Promise<HistoryEventPage> {
  const cursor = older ?? newer;
  const direction = newer ? sql`asc` : sql`desc`;
  // Include kind and ID so simultaneous events can span multiple pages.
  const edge = cursor ? sql`where (event.at, event.kind, event.id) ${newer ? sql`>` : sql`<`}
    (${cursor.at}::timestamptz, ${cursor.kind}, ${cursor.id}::uuid)` : sql``;
  const productIds = productId ? [...products, productId] : products;
  const kinds = kind ? [...actions, kind] : actions;
  const productFilter = (productIds.length || tags.length || liquorOnly) ? sql`and exists (
    select 1 from (
      select event.product_id where event.product_id is not null
      union all
      select line.product_id from klokkylen.stock_purchase_lines line
      where event.kind = 'stock-purchase' and line.stock_purchase_id = event.id
      union all
      select item.product_id from klokkylen.stock_count_items item
      where event.kind = 'stock-count' and item.count_id = event.id
    ) matched(product_id)
    where true
      ${productIds.length ? sql`and matched.product_id = any(array[${sql.join(productIds.map((id) => sql`${id}`), sql`, `)}]::uuid[])` : sql``}
      ${liquorOnly ? sql`and exists (
        select 1 from klokkylen.products liquor where liquor.id = matched.product_id and liquor.kind = 'liquor'
      )` : sql``}
      ${tags.length ? sql`and exists (
        select 1 from klokkylen.product_tags tag
        where tag.product_id = matched.product_id and tag.tag_key = any(array[${sql.join(tags.map((tag) => sql`${tag}`), sql`, `)}]::text[])
      )` : sql``}
  )` : sql``;
  const actorIds = by.filter((value) => !value.startsWith("name:"));
  const legacyNames = by.filter((value) => value.startsWith("name:")).map((value) => value.slice(5));
  const actorFilter = by.length ? sql`and (
    actor.account_id = any(array[${sql.join(actorIds.map((id) => sql`${id}`), sql`, `)}]::uuid[])
    or (actor.account_id is null and actor.name = any(array[${sql.join(legacyNames.map((name) => sql`${name}`), sql`, `)}]::text[]))
  )` : sql``;
  const matchingKinds = q ? historyEventKinds.filter((kind) =>
    historyEventLabels[kind].toLocaleLowerCase("sv-SE").includes(q.toLocaleLowerCase("sv-SE"))) : [];
  const rows = await db.execute<DatedHistoryEvent & { position: number; total: number }>(sql`
    with candidates as (
      select event.*, product.name as "productName", coalesce(actor.name, account.display_name) as "actorName",
        account.display_name as "currentActorName"
      from (${events}) event
      left join klokkylen.products product on product.id = event.product_id
      ${eventActor}
      left join klokkylen.accounts account on account.id = actor.account_id
      where event.at <= statement_timestamp()
        ${at ? sql`and event.at = ${at}::timestamptz`
          : sql`and event.at >= coalesce(${rangeStart(range)}, '-infinity')`}
        ${productFilter}
        ${kinds.length ? sql`and event.kind = any(array[${sql.join(kinds.map((kind) => sql`${kind}`), sql`, `)}]::text[])` : sql``}
        ${actorFilter}
        ${from ? sql`and event.at >= (${from}::date::timestamp at time zone 'Europe/Oslo')` : sql``}
        ${through ? sql`and event.at < ((${through}::date + 1)::timestamp at time zone 'Europe/Oslo')` : sql``}
    ), ranked as (
      select event.*,
        row_number() over (order by event.at desc, event.kind desc, event.id desc)::int as position,
        count(*) over ()::int as total
      from candidates event
      ${q ? sql`where strpos(lower(event."productName"), lower(${q})) > 0
        or strpos(lower(event."actorName"), lower(${q})) > 0
        or strpos(lower(event."currentActorName"), lower(${q})) > 0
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
