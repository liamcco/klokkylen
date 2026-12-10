import { sql } from "drizzle-orm";

export const effectiveEvents = sql`
  select effective_at as at, kind::text as kind, id, null::uuid as product_id from klokkylen.records
  where kind in ('stock-purchase', 'stock-count') and status = 'saved'
  union all
  select price.effective_date::timestamp at time zone 'Europe/Oslo', 'price', price.record_id, price.product_id
  from klokkylen.price_records price
  join klokkylen.records record on record.id = price.record_id and record.status = 'saved'
  union all
  select action.at, action.kind, bottle.id, bottle.product_id
  from klokkylen.liquor_bottles bottle
  cross join lateral (values
    (case when bottle.stock_purchase_id is null then bottle.arrived_at end, 'bottle-arrival'),
    (case when bottle.stock_purchase_id is not null or bottle.opened_at <> bottle.arrived_at then bottle.opened_at end, 'bottle-open'),
    (bottle.emptied_at, 'bottle-empty')
  ) action(at, kind)
  where bottle.removed_at is null and action.at is not null
`;

export const loggedEvents = sql`
  select event.*, ''::text as audit_key,
    coalesce(record.recorded_at, opening.recorded_at, audit.recorded_at) as recorded_at,
    null::timestamptz as effective_at,
    coalesce(record.account_id, bottle.account_id, audit.account_id) as account_id,
    coalesce(record.actor_name, bottle.actor_name, audit.actor_name) as actor_name,
    null::jsonb as report, null::jsonb as previous_lines
  from (${effectiveEvents}) event
  left join klokkylen.records record on event.kind in ('stock-purchase', 'stock-count', 'price') and record.id = event.id
  left join klokkylen.liquor_bottles bottle on event.kind = 'bottle-arrival' and bottle.id = event.id
  left join klokkylen.liquor_opening_stock opening on bottle.origin = 'opening-stock' and opening.product_id = bottle.product_id
  left join lateral (
    select audit.account_id, coalesce(audit.recorded_by, audit.actor_name) as actor_name, audit.recorded_at
    from klokkylen.liquor_bottle_history audit
    where event.kind in ('bottle-open', 'bottle-empty') and audit.bottle_id = event.id and case event.kind
      when 'bottle-open' then audit.action = 'open'
      when 'bottle-empty' then audit.action in ('empty', 'correct-emptying')
    end
    order by audit.revision desc limit 1
  ) audit on true
  union all
  select audit.recorded_at, correction.kind, bottle.id, bottle.product_id,
    audit.revision::text, audit.recorded_at, correction.at,
    audit.account_id, coalesce(audit.actor_name, audit.recorded_by), null, null
  from klokkylen.liquor_bottle_history audit
  join klokkylen.liquor_bottles bottle on bottle.id = audit.bottle_id
  join lateral (values
    ('reverse-opening', 'bottle-open-reversed', (audit.previous->>'openedAt')::timestamptz),
    ('restore', 'bottle-empty-restored', (audit.previous->>'emptiedAt')::timestamptz),
    ('correct-emptying', 'bottle-empty-corrected', (audit.previous->>'emptiedAt')::timestamptz),
    ('set-cost', 'bottle-cost-corrected', bottle.arrived_at),
    ('remove', 'bottle-removed', bottle.arrived_at)
  ) correction(action, kind, at) on audit.action = correction.action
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
