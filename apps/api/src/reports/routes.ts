import { asc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { auditActorName } from "../auth/audit-actor-name";
import { signInRequired, type ViewerEnv } from "../auth/viewer";
import { emptyReports, products } from "../db/schema";
import { RequestError, readBody, recordId } from "../http-input";
import { readObservation } from "../stock-counts/input";
import { StockCountError } from "../stock-counts/errors";
import { pendingReport } from "./reports";
import { resolveEmptyReport, EmptyReportResolutionError } from "./resolve";

export function reportRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  if (!db) return routes.all("*", (c) => c.json({ error: "Det gick inte att nå rapporterna." }, 503));

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  routes.onError((error, c) => {
    if (error instanceof RequestError) return c.json({ error: error.message }, error.status);
    if (error instanceof EmptyReportResolutionError) return c.json({ error: error.message }, error.status);
    if (error instanceof StockCountError) return c.json({ error: error.message }, 400);
    console.error("Empty report request failed", error);
    return c.json({ error: "Det gick inte att hantera rapporten." }, 500);
  });

  routes.get("/", async (c) => c.json(await db.select({
    id: emptyReports.id,
    productId: emptyReports.productId,
    productName: products.name,
    reportedAt: emptyReports.reportedAt,
    reportedBy: auditActorName(emptyReports.actorName),
  }).from(emptyReports).innerJoin(products, eq(products.id, emptyReports.productId))
    .where(pendingReport).orderBy(asc(emptyReports.reportedAt), asc(emptyReports.id))));

  routes.post("/:id/resolution", async (c) => {
    const accountId = c.get("viewer").accountId;
    if (!accountId) return c.json(signInRequired, 401);
    const id = recordId(c.req.param("id"));
    const { decision, quantity: submittedQuantity } = await readBody(c);
    if (decision !== "confirmed" && decision !== "denied") throw new RequestError("Bekräfta att drycken är slut eller ange antal kvar.");
    const quantity = decision === "confirmed" ? 0 : readObservation({ quantity: submittedQuantity }).quantity;

    const count = await resolveEmptyReport(db, { id, decision, quantity, accountId });
    return c.json(count, 201);
  });

  return routes;
}
