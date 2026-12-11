import { sql, type SQLWrapper } from "drizzle-orm";
import { liquorSellingPriceAt, sellingPriceAt } from "../catalogue/pricing";
import { liquorValue } from "../valuation/figures";

export function estimatedProfitBetween(from: SQLWrapper, through: SQLWrapper) {
  return sql`
    with margins as (
      select case product.kind when 'unit' then 'drinks' else 'liquor' end as view,
        -shortfall.quantity::numeric as quantity,
        case
          when product.kind = 'unit' and not shortfall.average_cost_known_after then null
          when product.kind = 'unit' then -shortfall.quantity::numeric *
          ${sellingPriceAt(sql`product.id`, sql`shortfall.effective_at`)}
        else ${liquorValue(sql`-shortfall.quantity`, liquorSellingPriceAt(sql`product.id`, sql`shortfall.effective_at`))}
        end + shortfall.quantity * shortfall.unit_cost_minor as margin
      from klokkylen.stock_movements shortfall
      join klokkylen.records record on record.id = shortfall.record_id and record.kind = 'stock-count'
      join klokkylen.products product on product.id = shortfall.product_id
      where shortfall.quantity < 0 and shortfall.effective_at between ${from} and ${through}
    ), totals as (
      select views.view,
        case when count(margins.view) = 0 then 0 else round(sum(margin)) end as amount,
        coalesce(sum(margins.quantity), 0) as quantity,
        coalesce(sum(margins.quantity) filter (where margin is null), 0) as unvalued
      from (values ('drinks'), ('liquor')) views(view)
      left join margins on margins.view = views.view
      group by views.view
    )
    select jsonb_object_agg(view, jsonb_build_object(
      'amountMinor', amount, 'unrecordedSales', quantity, 'unvalued', unvalued))
    from totals
  `;
}
