import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

const units = sql`line.quantity::bigint * coalesce(line.units_per_pack, 1)`;

export function unitsArrived(productId: SQLWrapper, after: SQLWrapper, through: SQLWrapper) {
  return sql<number>`(
    select coalesce(sum(${units}), 0)::double precision
    from klokkylen.stock_purchase_lines line
    join klokkylen.stock_purchases stockPurchase on stockPurchase.id = line.stock_purchase_id
    where line.product_id = ${productId}
      and (${after} is null or stockPurchase.arrived_at > ${after})
      and stockPurchase.arrived_at <= ${through}
  )`;
}

export function stockAt(productId: SQLWrapper, through: SQLWrapper): SQL<number>;
export function stockAt(productId: SQLWrapper, through: SQLWrapper, unknownWhenUntracked: true): SQL<number | null>;
export function stockAt(productId: SQLWrapper, through: SQLWrapper, unknownWhenUntracked = false) {
  const unobserved = unknownWhenUntracked ? sql`nullif(arrivals.quantity, 0)` : sql`arrivals.quantity`;
  return sql<number | null>`(
    select coalesce(latest.quantity + arrivals.quantity, ${unobserved})
    from (values (1)) as inventory(seed)
    left join lateral (
      select item.quantity, count.counted_at
      from klokkylen.stock_count_items item join klokkylen.stock_counts count on count.id = item.count_id
      where item.product_id = ${productId} and count.counted_at <= ${through}
      order by count.counted_at desc, count.saved_at desc, count.id desc limit 1
    ) latest on true
    cross join lateral (select ${unitsArrived(productId, sql`latest.counted_at`, through)} as quantity) arrivals
  )`;
}
