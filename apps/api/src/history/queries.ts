import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { historyEventKinds, historyEventLabels, type DatedHistoryEvent, type HistoryActorOption, type HistoryEventFilters, type HistoryEventPage, type HistoryRange } from "@klokkylen/contracts/history";

const loggedEvents = sql`
  select coalesce(price.effective_date::timestamp at time zone 'Europe/Oslo', record.effective_at) as at,
    case record.kind when 'bottle-opening' then 'bottle-open' when 'bottle-emptying' then 'bottle-empty'
      else record.kind::text end as kind,
    record.id, coalesce(price.product_id, line.product_id) as product_id,
    ''::text as audit_key, record.recorded_at, null::timestamptz as effective_at,
    record.account_id, record.actor_name, null::jsonb as report, null::jsonb as previous_lines
  from klokkylen.records record
  left join klokkylen.price_records price on record.kind = 'price' and price.record_id = record.id
  left join klokkylen.record_lines line on record.kind in ('bottle-opening', 'bottle-emptying') and line.record_id = record.id
  where record.status = 'saved' and (
    record.kind in ('stock-purchase', 'stock-count') or price.record_id is not null or line.id is not null
  )
  union all
  select report.superseded_at, 'report-superseded', report.id, report.product_id,
    '', report.superseded_at, null,
    coalesce(count.account_id, purchase.account_id),
    coalesce(count.actor_name, purchase.actor_name),
    jsonb_build_object('reportedAt', report.reported_at, 'reportedBy', report.actor_name,
      'source', jsonb_build_object(
        'kind', case when report.superseded_by_count_id is not null then 'count' else 'stock-purchase' end,
        'id', coalesce(report.superseded_by_count_id, report.superseded_by_stock_purchase_id),
        'withdrawn', coalesce(count.status, purchase.status) = 'void'
      )), null
  from klokkylen.empty_reports report
  left join klokkylen.records count on count.id = report.superseded_by_count_id
  left join klokkylen.records purchase on purchase.id = report.superseded_by_stock_purchase_id
  where report.superseded_at is not null
`;

function rangeStart(range: HistoryRange) {
  if (range === "all") return sql`null::timestamptz`;
  const hours = range === "24h" ? 24 : Number(range) * 24;
  return sql`statement_timestamp() - ${hours} * interval '1 hour'`;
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
      select line.product_id from klokkylen.record_lines line
      where event.kind in ('stock-purchase', 'stock-count') and line.record_id = event.id
      union all
      select (line->>'productId')::uuid from jsonb_array_elements(event.previous_lines) line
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
          select 1 from klokkylen.record_lines line
          join klokkylen.products product on product.id = line.product_id
          where line.record_id = event.id and strpos(lower(product.name), lower(${q})) > 0
        ))
        or (event.kind = 'stock-purchase' and exists (
          select 1 from klokkylen.products product
          where strpos(lower(product.name), lower(${q})) > 0 and product.id in (
            select line.product_id from klokkylen.record_lines line where line.record_id = event.id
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
