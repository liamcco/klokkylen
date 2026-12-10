import { sql, type SQLWrapper } from "drizzle-orm";
import { liquorSellingPriceAt, sellingPriceAt } from "../catalogue/pricing";
import { liquorShots } from "../valuation/queries";

export function estimatedProfitBetween(from: SQLWrapper, through: SQLWrapper) {
  return sql`
    with drink_sales as (
      -- A stock count's shortfall is reported as unrecorded sales, leaving at the average cost.
      select shortfall.product_id, shortfall.effective_at as counted_at, -shortfall.quantity as unrecorded_sales,
        shortfall.unit_cost_minor as purchase_cost
      from klokkylen.stock_movements shortfall
      join klokkylen.records count on count.id = shortfall.record_id and count.kind = 'stock-count'
      join klokkylen.products product on product.id = shortfall.product_id and product.kind = 'unit'
      where shortfall.quantity < 0 and shortfall.effective_at between ${from} and ${through}
    ), margins as (
      select 'drinks' as view, sale.unrecorded_sales::numeric as count, sale.unrecorded_sales::numeric * (
        ${sellingPriceAt(sql`sale.product_id`, sql`sale.counted_at`)} - sale.purchase_cost
      ) as margin
      from drink_sales sale
      union all
      -- Töm sells what was left in the bottle.
      select 'liquor', 1, ${liquorShots(sql`-emptying.quantity`)} * ${liquorSellingPriceAt(sql`product.id`, sql`emptying.effective_at`)}
        + emptying.quantity * emptying.unit_cost_minor
      from klokkylen.stock_movements emptying
      join klokkylen.records record on record.id = emptying.record_id and record.kind = 'bottle-emptying'
      join klokkylen.products product on product.id = emptying.product_id
      where emptying.quantity < 0 and emptying.effective_at between ${from} and ${through}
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
