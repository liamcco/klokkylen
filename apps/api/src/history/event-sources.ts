import { sql } from "drizzle-orm";
import { cataloguePriceBasis } from "../catalogue/pricing";

export const effectiveEvents = sql`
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
`;

export const loggedEvents = sql`
  select event.*, ''::text as audit_key,
    coalesce(purchase.saved_at, count.saved_at, price.created_at, opening.recorded_at, audit.recorded_at) as recorded_at,
    null::timestamptz as effective_at,
    coalesce(purchase.account_id, count.account_id, price.account_id, bottle.account_id, audit.account_id) as account_id,
    coalesce(purchase.actor_name, count.actor_name, price.actor_name, bottle.actor_name, audit.actor_name) as actor_name,
    null::jsonb as report, null::jsonb as previous_lines
  from (${effectiveEvents}) event
  left join klokkylen.stock_purchases purchase on event.kind = 'stock-purchase' and purchase.id = event.id
  left join klokkylen.stock_counts count on event.kind = 'stock-count' and count.id = event.id
  left join klokkylen.selling_prices price on event.kind = 'price' and price.id = event.id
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
  select audit.recorded_at, 'stock-purchase-correction', audit.stock_purchase_id, null,
    audit.revision::text, audit.recorded_at, (audit.previous_receipt->>'arrivedAt')::timestamptz,
    audit.account_id, coalesce(audit.actor_name, audit.recorded_by), null, audit.previous_receipt->'lines'
  from klokkylen.stock_purchase_audit audit where audit.revision > 1
  union all
  select audit.corrected_at, 'stock-count-correction', audit.count_id, audit.product_id,
    concat(audit.revision, ':', audit.product_id), audit.corrected_at, count.counted_at,
    audit.account_id, coalesce(audit.actor_name, audit.corrected_by), null, null
  from klokkylen.stock_count_corrections audit
  join klokkylen.stock_counts count on count.id = audit.count_id
  where count.withdrawn_at is null
  union all
  select audit.corrected_at, 'price-correction', audit.price_id, price.product_id,
    audit.revision::text, audit.corrected_at, audit.previous_effective_date::timestamp at time zone 'Europe/Oslo',
    audit.account_id, coalesce(audit.actor_name, audit.corrected_by), null, null
  from klokkylen.price_corrections audit
  join klokkylen.selling_prices price on price.id = audit.price_id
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
    coalesce(count.account_id, case when purchase.revision = 1 then purchase.account_id end),
    coalesce(count.actor_name, case when purchase.revision = 1 then purchase.actor_name end),
    jsonb_build_object('reportedAt', report.reported_at, 'reportedBy', report.actor_name,
      'source', jsonb_build_object(
        'kind', case when report.superseded_by_count_id is not null then 'count' else 'stock-purchase' end,
        'id', coalesce(report.superseded_by_count_id, report.superseded_by_stock_purchase_id),
        'withdrawn', count.withdrawn_at is not null
      )), null
  from klokkylen.empty_reports report
  left join klokkylen.stock_counts count on count.id = report.superseded_by_count_id
  left join klokkylen.stock_purchases purchase on purchase.id = report.superseded_by_stock_purchase_id
  where report.superseded_at is not null
`;
