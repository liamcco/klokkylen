import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

// Arrivals are the lines of saved Inköp records on the stock ledger, in units.
const arrivals = sql`klokkylen.record_lines line
    join klokkylen.records purchase on purchase.id = line.record_id
      and purchase.kind = 'stock-purchase' and purchase.status = 'saved'`;

type CountOrder = Record<"countedAt" | "savedAt" | "id", SQLWrapper>;

export function countChronology(count: CountOrder) {
  return [count.countedAt, count.savedAt, count.id];
}

const observationOrder = countChronology({
  countedAt: sql`observation.counted_at`,
  savedAt: sql`observation.saved_at`,
  id: sql`observation.id`,
});

function unitsArrived(productId: SQLWrapper, after: SQLWrapper, through: SQLWrapper) {
  return sql<number>`(
    select coalesce(sum(line.quantity), 0)::double precision
    from ${arrivals}
    where line.product_id = ${productId}
      and (${after} is null or purchase.effective_at > ${after})
      and purchase.effective_at <= ${through}
  )`;
}

function latestObservation(productId: SQLWrapper, cutoff: SQLWrapper) {
  return sql`
    select item.quantity, observation.counted_at
    from klokkylen.stock_count_items item
    join klokkylen.stock_counts observation on observation.id = item.count_id
    where item.product_id = ${productId} and observation.withdrawn_at is null and ${cutoff}
    order by ${sql.join(observationOrder.map((column) => sql`${column} desc`), sql`, `)}
    limit 1
  `;
}

function expectedQuantity(previous: SQLWrapper, arrivals: SQLWrapper) {
  return sql<number | null>`coalesce(${previous} + ${arrivals}, nullif(${arrivals}, 0))`;
}

export function stockAt(productId: SQLWrapper, through: SQLWrapper): SQL<number>;
export function stockAt(productId: SQLWrapper, through: SQLWrapper, unknownWhenUntracked: true): SQL<number | null>;
export function stockAt(productId: SQLWrapper, through: SQLWrapper, unknownWhenUntracked = false) {
  const expected = expectedQuantity(sql`latest.quantity`, sql`arrivals.quantity`);
  return sql<number | null>`(
    select ${unknownWhenUntracked ? expected : sql`coalesce(${expected}, 0)`}
    from (values (1)) as inventory(seed)
    left join lateral (${latestObservation(productId, sql`observation.counted_at <= ${through}`)}) latest on true
    cross join lateral (select ${unitsArrived(productId, sql`latest.counted_at`, through)} as quantity) arrivals
  )`;
}

export const currentStock = stockAt(sql`"products"."id"`, sql`now()`);

function reconcileObservation(
  productId: SQLWrapper,
  countedAt: SQLWrapper,
  quantity: SQLWrapper,
  previousAt: SQLWrapper,
  previousQuantity: SQLWrapper,
) {
  return sql`
    select expected.quantity as expected_quantity,
      greatest(expected.quantity - ${quantity}, 0) as inferred_sales,
      greatest(${quantity} - expected.quantity, 0) as stock_adjustment
    from (select ${unitsArrived(productId, previousAt, countedAt)} as units) arrivals
    cross join lateral (select ${expectedQuantity(previousQuantity, sql`arrivals.units`)} as quantity) expected
  `;
}

export function stockCountReconciliation(productId: SQLWrapper, quantity: SQLWrapper, count: CountOrder) {
  const prior = latestObservation(productId, sql`
    (${sql.join(observationOrder, sql`, `)}) < (${sql.join(countChronology(count), sql`, `)})
  `);
  const reconciliation = reconcileObservation(
    productId, count.countedAt, quantity, sql`previous.counted_at`, sql`previous.quantity`,
  );
  return sql`
    select previous.counted_at as previous_counted_at, reconciliation.*
    from (values (1)) as inventory(seed)
    left join lateral (${prior}) previous on true
    cross join lateral (${reconciliation}) reconciliation
  `;
}

export function reconciledCounts(productIds: SQLWrapper, from: SQLWrapper, through?: SQLWrapper) {
  return sql`
    with observations as (
      select item.product_id, item.count_id, item.quantity, observation.counted_at,
        lag(item.quantity) over chronological as previous_quantity,
        lag(observation.counted_at) over chronological as previous_at
      from klokkylen.stock_count_items item
      join klokkylen.stock_counts observation on observation.id = item.count_id
      where item.product_id in (${productIds}) and observation.withdrawn_at is null
        ${through ? sql`and observation.counted_at <= ${through}` : sql``}
      window chronological as (partition by item.product_id order by ${sql.join(observationOrder, sql`, `)})
    )
    select counted.product_id, counted.count_id, counted.counted_at, reconciliation.*
    from observations counted
    cross join lateral (${reconcileObservation(
      sql`counted.product_id`, sql`counted.counted_at`, sql`counted.quantity`,
      sql`counted.previous_at`, sql`counted.previous_quantity`,
    )}) reconciliation
    where counted.counted_at >= ${from}
  `;
}

export function purchaseCostAt(productId: SQLWrapper, through: SQLWrapper) {
  return sql`coalesce((
    select sum(line.quantity * line.unit_cost_minor) / sum(line.quantity)
    from ${arrivals}
    where line.product_id = ${productId} and purchase.effective_at <= ${through}
    group by purchase.id
    order by purchase.effective_at desc, purchase.recorded_at desc, purchase.id desc
    limit 1
  ), (
    select item.opening_unit_cost_minor
    from klokkylen.stock_count_items item
    where item.product_id = ${productId} and item.opening_unit_cost_minor is not null
  ))`;
}
