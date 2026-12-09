import { sql } from "drizzle-orm";
import { products, productTags, tags } from "../db/schema";

export const catalogueTags = sql<string[]>`array(
  select ${tags.name} from ${productTags} join ${tags} on ${tags.key} = ${productTags.tagKey}
  where ${productTags.productId} = ${products.id} order by ${tags.key}
)`;
