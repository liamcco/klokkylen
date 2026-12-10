import { sql } from "drizzle-orm";

export const effectiveEvents = sql`
  select effective_at as at, kind::text as kind, id, null::uuid as product_id from klokkylen.records
  where kind in ('stock-purchase', 'stock-count') and status = 'saved'
  union all
  select price.effective_date::timestamp at time zone 'Europe/Oslo', 'price', price.record_id, price.product_id
  from klokkylen.price_records price
  join klokkylen.records record on record.id = price.record_id and record.status = 'saved'
  union all
  select record.effective_at, case record.kind when 'bottle-opening' then 'bottle-open' else 'bottle-empty' end, record.id, line.product_id
  from klokkylen.records record
  join klokkylen.record_lines line on line.record_id = record.id
  where record.kind in ('bottle-opening', 'bottle-emptying') and record.status = 'saved'
`;
