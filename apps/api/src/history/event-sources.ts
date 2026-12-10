import { sql } from "drizzle-orm";
import { cataloguePriceBasis } from "../catalogue/pricing";

export const effectiveEvents = sql`
  select effective_at as at, 'stock-purchase' as kind, id, null::uuid as product_id from klokkylen.records
  where kind = 'stock-purchase' and status = 'saved'
  union all
  select counted_at, 'stock-count', id, null from klokkylen.stock_counts where withdrawn_at is null
  union all
  select effective_date::timestamp at time zone 'Europe/Oslo', 'price', id, product_id
  from klokkylen.selling_prices price
  where exists (select 1 from klokkylen.products product where product.id = price.product_id and price.price_basis = ${cataloguePriceBasis(sql`product.kind`)})
  union all
  select record.effective_at, case record.kind when 'bottle-opening' then 'bottle-open' else 'bottle-empty' end, record.id, line.product_id
  from klokkylen.records record
  join klokkylen.record_lines line on line.record_id = record.id
  where record.kind in ('bottle-opening', 'bottle-emptying') and record.status = 'saved'
`;

export const loggedEvents = sql`
  select event.*, ''::text as audit_key,
    coalesce(record.recorded_at, count.saved_at, price.created_at) as recorded_at,
    null::timestamptz as effective_at,
    coalesce(record.account_id, count.account_id, price.account_id) as account_id,
    coalesce(record.actor_name, count.actor_name, price.actor_name) as actor_name,
    null::jsonb as report, null::jsonb as previous_lines
  from (${effectiveEvents}) event
  left join klokkylen.records record on event.kind in ('stock-purchase', 'bottle-open', 'bottle-empty') and record.id = event.id
  left join klokkylen.stock_counts count on event.kind = 'stock-count' and count.id = event.id
  left join klokkylen.selling_prices price on event.kind = 'price' and price.id = event.id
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
  select report.superseded_at, 'report-superseded', report.id, report.product_id,
    '', report.superseded_at, null,
    coalesce(count.account_id, purchase.account_id),
    coalesce(count.actor_name, purchase.actor_name),
    jsonb_build_object('reportedAt', report.reported_at, 'reportedBy', report.actor_name,
      'source', jsonb_build_object(
        'kind', case when report.superseded_by_count_id is not null then 'count' else 'stock-purchase' end,
        'id', coalesce(report.superseded_by_count_id, report.superseded_by_stock_purchase_id),
        'withdrawn', count.withdrawn_at is not null
      )), null
  from klokkylen.empty_reports report
  left join klokkylen.stock_counts count on count.id = report.superseded_by_count_id
  left join klokkylen.records purchase on purchase.id = report.superseded_by_stock_purchase_id
  where report.superseded_at is not null
`;
