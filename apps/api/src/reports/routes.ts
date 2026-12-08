import { and, asc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { accountName } from "../auth/account-name";
import { signInRequired, type ViewerEnv } from "../auth/viewer";
import { emptyReports, products } from "../db/schema";
import { RequestError, readBody, recordId } from "../http-input";
import { lockInventory } from "../liquor/bottles";
import { readObservation } from "../stock-counts/input";
import { saveStockCount } from "../stock-counts/save";
import { pendingReport } from "./reports";

export function reportRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  if (!db) return routes.all("*", (c) => c.json({ error: "Det gick inte att nå rapporterna." }, 503));

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  routes.onError((error, c) => {
    if (error instanceof RequestError) return c.json({ error: error.message }, error.status);
    console.error("Empty report request failed", error);
    return c.json({ error: "Det gick inte att hantera rapporten." }, 500);
  });

  routes.get("/", async (c) => c.json(await db.select({
    id: emptyReports.id,
    productId: emptyReports.productId,
    productName: products.name,
    reportedAt: emptyReports.reportedAt,
    reportedBy: accountName(emptyReports.reporterId),
  }).from(emptyReports).innerJoin(products, eq(products.id, emptyReports.productId))
    .where(pendingReport).orderBy(asc(emptyReports.reportedAt), asc(emptyReports.id))));

  routes.post("/:id/resolution", async (c) => {
    const accountId = c.get("viewer").accountId;
    if (!accountId) return c.json(signInRequired, 401);
    const id = recordId(c.req.param("id"));
    const { decision, quantity: submittedQuantity } = await readBody(c);
    if (decision !== "confirmed" && decision !== "denied") throw new RequestError("Bekräfta att drycken är slut eller ange antal kvar.");
    const quantity = decision === "confirmed" ? 0 : readObservation({ quantity: submittedQuantity }).quantity;
    if (decision === "denied" && quantity === 0) throw new RequestError("Ange hur många som finns kvar, minst en.");

    const count = await db.transaction(async (tx) => {
      await lockInventory(tx);
      const [report] = await tx.select({ productId: emptyReports.productId }).from(emptyReports)
        .where(and(eq(emptyReports.id, id), pendingReport));
      if (!report) throw new RequestError("Rapporten väntar inte längre på kontroll. Ladda om sidan.", 409);
      const count = await saveStockCount(tx, [{ productId: report.productId, quantity, note: null }], accountId);
      await tx.update(emptyReports).set({ countId: count.id, decision }).where(eq(emptyReports.id, id));
      return count;
    });
    return c.json({ id: count.id }, 201);
  });

  return routes;
}
