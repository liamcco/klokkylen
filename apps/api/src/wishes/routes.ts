import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { maxWishUrlLength } from "../../../../shared/wishes";
import { signInRequired, type ViewerEnv } from "../auth/viewer";
import { drinkWishes, wishGroups } from "../db/schema";
import { RequestError, readBody, recordId } from "../http-input";

function readSystembolagetProduct(value: unknown) {
  const error = "Ange en produktlänk från Systembolaget.";
  if (typeof value !== "string" || value.length > maxWishUrlLength) throw new RequestError(error);
  const url = URL.parse(value.trim());
  if (!url || !["http:", "https:"].includes(url.protocol) ||
    !["systembolaget.se", "www.systembolaget.se"].includes(url.hostname) || url.port || url.username || url.password) {
    throw new RequestError(error);
  }
  const match = /^\/produkt\/[a-z0-9-]+\/(?:[a-z0-9-]+-)?([0-9]+)\/?$/i.exec(url.pathname);
  const productNumber = match?.[1];
  if (!productNumber) throw new RequestError(error);
  const path = url.pathname.replace(/\/$/, "");
  return { productNumber, productUrl: `https://www.systembolaget.se${path}/` };
}

export function wishRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  if (!db) return routes.all("*", (c) => c.json({ error: "Det gick inte att nå önskelistan." }, 503));
  const active = isNull(wishGroups.archivedAt);

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  routes.onError((error, c) => {
    if (error instanceof RequestError) return c.json({ error: error.message }, error.status);
    console.error("Wishlist request failed", error);
    return c.json({ error: "Det gick inte att hantera önskemålet." }, 500);
  });

  routes.post("/submit", async (c) => {
    const accountId = c.get("viewer").accountId;
    if (!accountId) return c.json(signInRequired, 401);
    const product = readSystembolagetProduct((await readBody(c)).productUrl);
    await db.transaction(async (tx) => {
      // Keep the active group locked until the member wish is saved, including when it already existed.
      const [group] = await tx.insert(wishGroups).values(product).onConflictDoUpdate({
        target: wishGroups.productNumber, targetWhere: active, set: { productNumber: product.productNumber },
      }).returning({ id: wishGroups.id });
      if (!group) throw new Error("Wish group save returned no record.");
      await tx.insert(drinkWishes).values({ groupId: group.id, accountId }).onConflictDoNothing();
    });
    return c.json({ saved: true }, 201);
  });

  routes.get("/", async (c) => {
    const memberCount = sql<number>`count(*)::int`;
    return c.json(await db.select({
      id: wishGroups.id,
      productNumber: wishGroups.productNumber,
      productUrl: wishGroups.productUrl,
      memberCount,
    }).from(wishGroups).innerJoin(drinkWishes, eq(drinkWishes.groupId, wishGroups.id))
      .where(active).groupBy(wishGroups.id)
      .orderBy(desc(memberCount), asc(wishGroups.createdAt), asc(wishGroups.id)));
  });

  routes.post("/:id/archive", async (c) => {
    const accountId = c.get("viewer").accountId;
    if (!accountId) return c.json(signInRequired, 401);
    const id = recordId(c.req.param("id"));
    const [archived] = await db.update(wishGroups).set({ archivedAt: sql`now()`, archivedBy: accountId })
      .where(and(eq(wishGroups.id, id), active)).returning({ id: wishGroups.id });
    if (!archived) throw new RequestError("Önskemålet finns inte i den aktiva önskelistan.", 404);
    return c.json(archived);
  });

  return routes;
}
