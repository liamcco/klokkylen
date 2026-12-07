import { and, eq, sql } from "drizzle-orm";
import { products, productTags, tags } from "../db/schema";

import { expectedStock } from "../stock-counts/queries";

export const visibleFridgeDrink = and(eq(products.kind, "unit"), sql`(${products.active} or ${expectedStock} > 0)`);

export const catalogueTags = sql<string[]>`array(
  select ${tags.name} from ${productTags} join ${tags} on ${tags.key} = ${productTags.tagKey}
  where ${productTags.productId} = ${products.id} order by ${tags.key}
)`;
