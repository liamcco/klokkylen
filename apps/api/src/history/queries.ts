import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { historyEventKinds, historyEventLabels, type DatedHistoryEvent, type HistoryActorOption, type HistoryEventFilters, type HistoryEventPage, type HistoryRange, type InventoryHistory } from "@klokkylen/contracts/history";
import { stockAndValueAt } from "../valuation/queries";
import { effectiveEvents, loggedEvents } from "./event-sources";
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

export type EventCursor = { at: string; kind: DatedHistoryEvent["kind"]; id: string; auditKey?: string };
const pageSize = 25;

function cursorFor({ at, kind, id, auditKey }: DatedHistoryEvent) {
  return auditKey ? [at, kind, id, auditKey].join(",") : [at, kind, id].join(",");
}

export async function historyActors(db: PostgresJsDatabase): Promise<HistoryActorOption[]> {
  const rows = await db.execute<HistoryActorOption>(sql`
    with actors as (
      select distinct event.account_id, event.actor_name as name
      from (${loggedEvents}) event
      where event.account_id is not null or nullif(btrim(event.actor_name), '') is not null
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
  // Corrections can share a recorded time and record ID, so include the audit row's key.
  const edge = cursor ? sql`where (event.at, event.kind, event.id, event.audit_key) ${newer ? sql`>` : sql`<`}
    (${cursor.at}::timestamptz, ${cursor.kind}, ${cursor.id}::uuid, ${cursor.auditKey ?? ""})` : sql``;
  const productIds = productId ? [...products, productId] : products;
  const kinds = kind ? [...actions, kind] : actions;
  const productFilter = (productIds.length || tags.length || liquorOnly) ? sql`and exists (
    select 1 from (
      select event.product_id where event.product_id is not null
      union all
      select line.product_id from klokkylen.stock_purchase_lines line
      where event.kind in ('stock-purchase', 'stock-purchase-correction') and line.stock_purchase_id = event.id
      union all
      select (line->>'productId')::uuid from jsonb_array_elements(event.previous_lines) line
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
    event.account_id = any(array[${sql.join(actorIds.map((id) => sql`${id}`), sql`, `)}]::uuid[])
    or (event.account_id is null and event.actor_name = any(array[${sql.join(legacyNames.map((name) => sql`${name}`), sql`, `)}]::text[]))
  )` : sql``;
  const matchingKinds = q ? historyEventKinds.filter((kind) =>
    historyEventLabels[kind].toLocaleLowerCase("sv-SE").includes(q.toLocaleLowerCase("sv-SE"))) : [];
  const rows = await db.execute<DatedHistoryEvent & { position: number; total: number }>(sql`
    with candidates as (
      select event.*, product.name as "productName", coalesce(event.actor_name, account.display_name) as "actorName",
        account.display_name as "currentActorName"
      from (${loggedEvents}) event
      left join klokkylen.products product on product.id = event.product_id
      left join klokkylen.accounts account on account.id = event.account_id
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
        row_number() over (order by event.at desc, event.kind desc, event.id desc, event.audit_key desc)::int as position,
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
        or (event.kind in ('stock-purchase', 'stock-purchase-correction') and exists (
          select 1 from klokkylen.products product
          where strpos(lower(product.name), lower(${q})) > 0 and product.id in (
            select line.product_id from klokkylen.stock_purchase_lines line where line.stock_purchase_id = event.id
            union all
            select (line->>'productId')::uuid from jsonb_array_elements(event.previous_lines) line
          )
        ))` : sql``}
    )
    select to_jsonb(event.at) as at, event.kind, event.id, event.product_id as "productId",
      event."productName", event."actorName", event.position, event.total,
      event.audit_key as "auditKey", to_jsonb(event.recorded_at) as "recordedAt", to_jsonb(event.effective_at) as "effectiveAt", event.report
    from ranked event
    ${edge}
    order by event.at ${direction}, event.kind ${direction}, event.id ${direction}, event.audit_key ${direction}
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
