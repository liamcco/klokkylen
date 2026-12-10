import { sql, type SQLWrapper } from "drizzle-orm";
import { liquorSellingPriceAt, sellingPriceAt } from "../catalogue/pricing";
import { purchaseCostAt, reconciledCounts } from "../inventory/stock";
import { liquorShots } from "../valuation/queries";

export function estimatedProfitBetween(from: SQLWrapper, through: SQLWrapper) {
  return sql`
    with drink_sales as (
      ${reconciledCounts(sql`select id from klokkylen.products where kind = 'unit'`, from, through)}
    ), margins as (
      select 'drinks' as view, sale.inferred_sales::numeric as count, sale.inferred_sales::numeric * (
        ${sellingPriceAt(sql`sale.product_id`, "per-container", sql`sale.counted_at`)} -
        ${purchaseCostAt(sql`sale.product_id`, sql`sale.counted_at`)}
      ) as margin
      from drink_sales sale where sale.inferred_sales > 0
      union all
      select 'liquor', 1, ${liquorShots} * ${liquorSellingPriceAt(sql`product.id`, sql`bottle.emptied_at`)} - bottle.cost_minor
      from klokkylen.liquor_bottles bottle
      join klokkylen.products product on product.id = bottle.product_id
      where bottle.removed_at is null and bottle.emptied_at between ${from} and ${through}
    ), totals as (
      select views.view,
        case when count(margins.view) = 0 then 0 else round(sum(margin)) end as amount,
        coalesce(sum(margins.count) filter (where margin is null), 0) as unvalued
      from (values ('drinks'), ('liquor')) views(view)
      left join margins on margins.view = views.view
      group by views.view
    )
    select jsonb_object_agg(view, jsonb_build_object('amountMinor', amount, 'unvalued', unvalued))
    from totals
  `;
}
