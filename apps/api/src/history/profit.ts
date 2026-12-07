import { sql, type SQLWrapper } from "drizzle-orm";
import { purchaseCostAt, sellingPriceAt, unitsArrived } from "../shipments/queries";
import { liquorShots } from "../valuation/queries";

export function estimatedProfitBetween(from: SQLWrapper, through: SQLWrapper) {
  return sql`
    with observations as (
      select item.product_id, item.quantity, count.counted_at,
        lag(item.quantity) over chronological as previous_quantity,
        lag(count.counted_at) over chronological as previous_at
      from klokkylen.stock_count_items item
      join klokkylen.stock_counts count on count.id = item.count_id
      join klokkylen.products product on product.id = item.product_id
      where product.container = 'can' and count.counted_at <= ${through}
      window chronological as (partition by item.product_id order by count.counted_at, count.saved_at, count.id)
    ), can_sales as (
      select observation.product_id, observation.counted_at,
        greatest(coalesce(observation.previous_quantity, 0) + ${unitsArrived(
          sql`observation.product_id`, sql`observation.previous_at`, sql`observation.counted_at`,
        )} - observation.quantity, 0)::numeric as quantity
      from observations observation where observation.counted_at >= ${from}
    ), margins as (
      select 'cans' as view, sale.quantity as count, sale.quantity * (
        ${sellingPriceAt(sql`sale.product_id`, sql`sale.counted_at`)} -
        ${purchaseCostAt(sql`sale.product_id`, sql`sale.counted_at`)}
      ) as margin
      from can_sales sale where sale.quantity > 0
      union all
      select 'liquor', 1, case when ${liquorShots} = 0 then -bottle.cost_minor
        else ${liquorShots} * ${sellingPriceAt(sql`product.id`, sql`bottle.emptied_at`, "liquor")} - bottle.cost_minor end
      from klokkylen.liquor_bottles bottle
      join klokkylen.products product on product.id = bottle.product_id
      where bottle.removed_at is null and bottle.emptied_at between ${from} and ${through}
    ), totals as (
      select views.view,
        case when count(margins.view) = 0 then 0 else round(sum(margin)) end as amount,
        coalesce(sum(margins.count) filter (where margin is null), 0) as unvalued
      from (values ('cans'), ('liquor')) views(view)
      left join margins on margins.view = views.view
      group by views.view
    )
    select jsonb_object_agg(view, jsonb_build_object('amountMinor', amount, 'unvalued', unvalued))
    from totals
  `;
}
