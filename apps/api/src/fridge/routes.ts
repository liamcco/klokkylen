import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { signInRequired, type ViewerEnv } from "../auth/viewer";
import { setDrinkHeart } from "../hearts/hearts";
import { RequestError, readBody, readText, recordId } from "../http-input";
import { addEmptyReport } from "../reports/reports";
import { readFridgeDrinks } from "./drinks";

export function fridgeRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  // The catalogue mount handles database unavailability for all legacy /products paths.
  if (!db) return routes;

  routes.use("/fridge/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });

  routes.onError((error, c) => {
    if (error instanceof RequestError) return c.json({ error: error.message }, error.status);
    console.error("Fridge request failed", error);
    return c.json({ error: "Could not complete the catalogue request." }, 500);
  });

  routes.get("/fridge", async (c) => {
    const code = c.req.query("barcode");
    const barcode = code === undefined ? undefined : readText(code, "Barcode", 128);
    return c.json(await readFridgeDrinks(db, c.get("viewer").accountId, barcode));
  });

  routes.post("/fridge/:id/empty-report", async (c) => {
    const accountId = c.get("viewer").accountId;
    if (!accountId) return c.json(signInRequired, 401);
    const report = await addEmptyReport(db, recordId(c.req.param("id")), accountId);
    return c.json({ id: report.id }, 201);
  });

  routes.put("/fridge/:id/heart", async (c) => {
    const accountId = c.get("viewer").accountId;
    if (!accountId) return c.json(signInRequired, 401);
    const productId = recordId(c.req.param("id"));
    const { hearted } = await readBody(c);
    if (typeof hearted !== "boolean") throw new RequestError("Välj om du vill gilla drycken.");
    await setDrinkHeart(db, productId, accountId, hearted);
    return c.json({ hearted });
  });

  return routes;
}
