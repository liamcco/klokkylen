import { sql, type SQLWrapper } from "drizzle-orm";

export const topSellerLimit = 10;

/**
 * The products with the most unrecorded sales between two times, per inventory view. Sales are not recorded one by one:
 * what a stock count finds missing is counted as sold, as in the estimated profit.
 */
export function topSellersBetween(from: SQLWrapper, through: SQLWrapper) {
  return sql`
    with sold as (
      select case product.kind when 'unit' then 'drinks' else 'liquor' end as view,
        product.id as "productId", product.name,
        sum(-shortfall.quantity) as quantity,
        row_number() over (
          partition by product.kind order by sum(-shortfall.quantity) desc, product.name, product.id
        ) as place
      from klokkylen.stock_movements shortfall
      join klokkylen.records record on record.id = shortfall.record_id and record.kind = 'stock-count'
      join klokkylen.products product on product.id = shortfall.product_id
      where shortfall.quantity < 0 and shortfall.effective_at between ${from} and ${through}
      group by product.id, product.name, product.kind
    )
    select jsonb_build_object(
      'drinks', coalesce(jsonb_agg(to_jsonb(sold) - 'view' - 'place' order by place) filter (where view = 'drinks'), '[]'::jsonb),
      'liquor', coalesce(jsonb_agg(to_jsonb(sold) - 'view' - 'place' order by place) filter (where view = 'liquor'), '[]'::jsonb)
    )
    from sold
    where place <= ${topSellerLimit}
  `;
}
