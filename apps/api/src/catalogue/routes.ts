import { and, asc, desc, eq, getColumns, lte, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { signInRequired, type ViewerEnv } from "../auth/viewer";
import { auditActorName } from "../auth/audit-actor-name";
import { catalogueChanges, drinkHearts, liquorBottles, liquorOpeningStock, products, productBarcodes, productTags, tags, sellingPrices, priceCorrections, stockPurchaseLines, stockCountItems } from "../db/schema";
import { RequestError, readBody, readObject, readText, recordId } from "../http-input";
import { stockAvailability } from "@klokkylen/contracts/catalogue";
import { lockInventory } from "../inventory/lock";
import { addEmptyReport, hasPendingReport } from "../reports/reports";
import { expectedStock } from "../stock-counts/queries";
import { readPrice, readProduct } from "./input";
import { lookupBarcode } from "./open-food-facts";
import { catalogueTags, visibleFridgeDrink } from "./queries";
import { cataloguePriceBasis, priceBasisByProductKind } from "./price-basis";

const osloDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Oslo", dateStyle: "short" });

async function assignTags(db: PostgresJsDatabase, productId: string, entries: (typeof tags.$inferInsert)[]) {
  if (!entries.length) return;
  await db.insert(tags).values(entries).onConflictDoNothing();
  await db.insert(productTags).values(entries.map(({ key }) => ({ productId, tagKey: key })));
}

export function catalogueRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  if (!db) {
    return routes.all("*", (c) => c.json({ error: "Catalogue database is unavailable." }, 503));
  }

  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });

  routes.onError((error, c) => {
    if (error instanceof RequestError) return c.json({ error: error.message }, error.status);

    const cause = error.cause ?? error;
    if (cause && typeof cause === "object" && "constraint_name" in cause) {
      if (cause.constraint_name === "product_barcodes_pkey") {
        return c.json({ error: "A barcode is already registered to another product." }, 409);
      }
      if (cause.constraint_name === "selling_prices_product_basis_date" ||
          cause.constraint_name === "selling_prices_product_price_basis_date") {
        return c.json({ error: "A price already takes effect on that date. Choose another date or correct the existing entry." }, 409);
      }
    }

    console.error("Catalogue request failed", error);
    return c.json({ error: "Could not complete the catalogue request." }, 500);
  });

  const currentPrice = (today: string) => {
    const price = db.select({ amountMinor: sellingPrices.amountMinor })
      .from(sellingPrices)
      .where(and(eq(sellingPrices.productId, products.id), eq(sellingPrices.priceBasis, cataloguePriceBasis(products.kind)), lte(sellingPrices.effectiveDate, today)))
      .orderBy(desc(sellingPrices.effectiveDate))
      .limit(1);
    return sql<number | null>`(${price})`;
  };

  routes.get("/fridge", async (c) => {
    const accountId = c.get("viewer").accountId;
    const code = c.req.query("barcode");
    const barcode = code === undefined ? undefined : readText(code, "Barcode", 128);
    const barcodeMatch = barcode === undefined ? undefined : eq(products.id, db
      .select({ productId: productBarcodes.productId })
      .from(productBarcodes)
      .where(eq(productBarcodes.barcode, barcode)));
    const drinks = await db.select({
      id: products.id,
      name: products.name,
      description: products.description,
      productUrl: products.productUrl,
      shelf: products.shelf,
      container: products.container,
      volumeMl: products.volumeMl,
      alcoholByVolume: products.alcoholByVolume,
      imageUrl: products.imageUrl,
      tags: catalogueTags,
      currentPriceMinor: currentPrice(osloDate.format(new Date())),
      expectedStock,
      reportedEmpty: hasPendingReport,
      heartCount: sql<number>`(select count(*)::int from ${drinkHearts} where ${drinkHearts.productId} = ${products.id})`,
      hearted: sql<boolean>`exists (select 1 from ${drinkHearts}
        where ${drinkHearts.productId} = ${products.id} and ${drinkHearts.accountId} = ${accountId})`,
    }).from(products)
      .where(and(visibleFridgeDrink, barcodeMatch))
      .orderBy(asc(sql`${hasPendingReport} or ${expectedStock} = 0`), asc(sql`lower(${products.name})`), asc(products.id));
    return c.json(drinks.map(({ expectedStock, ...drink }) => ({
      ...drink,
      availability: stockAvailability(drink.reportedEmpty ? 0 : expectedStock),
    })));
  });

  routes.post("/fridge/:id/empty-report", async (c) => {
    const accountId = c.get("viewer").accountId;
    if (!accountId) return c.json(signInRequired, 401);
    const productId = recordId(c.req.param("id"));
    const report = await db.transaction(async (tx) => {
      await lockInventory(tx);
      return addEmptyReport(tx, productId, accountId);
    });
    return c.json({ id: report.id }, 201);
  });

  routes.put("/fridge/:id/heart", async (c) => {
    const accountId = c.get("viewer").accountId;
    if (!accountId) return c.json(signInRequired, 401);
    const productId = recordId(c.req.param("id"));
    const { hearted } = await readBody(c);
    if (typeof hearted !== "boolean") throw new RequestError("Välj om du vill gilla drycken.");

    await db.transaction(async (tx) => {
      const [drink] = await tx.select({ id: products.id }).from(products)
        .where(and(eq(products.id, productId), visibleFridgeDrink)).for("share");
      if (!drink) throw new RequestError("Drycken finns inte i kylen.", 404);
      if (hearted) {
        await tx.insert(drinkHearts).values({ productId, accountId }).onConflictDoNothing();
      } else {
        await tx.delete(drinkHearts).where(and(eq(drinkHearts.productId, productId), eq(drinkHearts.accountId, accountId)));
      }
    });
    return c.json({ hearted });
  });

  routes.get("/barcode-lookup/:barcode", async (c) => {
    const barcode = c.req.param("barcode");
    if (!/^\d{8,14}$/.test(barcode)) throw new RequestError("Enter a barcode of 8 to 14 digits.");
    try {
      return c.json({ product: await lookupBarcode(barcode) });
    } catch (error) {
      console.error("Open Food Facts lookup failed", error);
      return c.json({ error: "Open Food Facts svarar inte just nu." }, 502);
    }
  });

  routes.get("/tags", async (c) => {
    const entries = await db.select({ name: tags.name }).from(tags).orderBy(asc(tags.key));
    return c.json(entries.map(({ name }) => name));
  });

  routes.get("/", async (c) => {
    const today = osloDate.format(new Date());
    const search = c.req.query("q")?.trim();
    const query = search ? readText(search, "Search", 160) : "";
    const matchingBarcode = db.select({ productId: productBarcodes.productId })
      .from(productBarcodes).where(eq(productBarcodes.barcode, query));
    const result = await db.select({
      ...getColumns(products),
      barcodes: sql<string[]>`array(
        select ${productBarcodes.barcode} from ${productBarcodes}
        where ${productBarcodes.productId} = ${products.id} order by ${productBarcodes.barcode}
      )`,
      tags: catalogueTags,
      currentPriceMinor: currentPrice(today),
      expectedStock: sql<number | null>`case when ${products.kind} = 'unit' then ${expectedStock} end`,
    }).from(products)
      .where(query ? sql`strpos(lower(${products.name}), lower(${query})) > 0 or ${products.id} in (${matchingBarcode})` : undefined)
      .orderBy(asc(sql`lower(${products.name})`), asc(products.id));
    return c.json({ products: result, today });
  });

  routes.post("/", async (c) => {
    const body = await readBody(c);
    const { barcodes, tagEntries = [], ...details } = readProduct(body);
    const accountId = c.get("viewer").accountId;
    const initialPrice = details.kind === "unit" ? readPrice(readObject(body.initialPrice)) : null;
    const product = await db.transaction(async (tx) => {
      const [product] = await tx.insert(products).values(details).returning();
      if (!product) throw new Error("Product insert returned no record.");
      if (barcodes.length) {
        await tx.insert(productBarcodes).values(barcodes.map((barcode) => ({ barcode, productId: product.id })));
      }
      if (initialPrice) await tx.insert(sellingPrices).values({ ...initialPrice, productId: product.id, priceBasis: "per-container", accountId });
      await tx.insert(catalogueChanges).values({ productId: product.id, action: "register", accountId });
      await assignTags(tx, product.id, tagEntries);
      return product;
    });
    return c.json({ id: product.id }, 201);
  });

  routes.put("/:id", async (c) => {
    const id = recordId(c.req.param("id"));
    const body = await readBody(c);
    await db.transaction(async (tx) => {
      await lockInventory(tx);
      const [product] = await tx.select({
        kind: products.kind, alcoholByVolume: products.alcoholByVolume, imageUrl: products.imageUrl,
      }).from(products).where(eq(products.id, id)).for("update");
      if (!product) throw new RequestError("Product not found.", 404);
      const { barcodes, tagEntries, ...details } = readProduct(body, product);
      if (product.kind !== details.kind) {
        const [history] = await tx.execute<{ recorded: boolean }>(sql`
          select exists (select 1 from ${liquorOpeningStock} where ${liquorOpeningStock.productId} = ${id})
            or exists (select 1 from ${stockPurchaseLines} where ${stockPurchaseLines.productId} = ${id})
            or exists (select 1 from ${liquorBottles} where ${liquorBottles.productId} = ${id})
            or (${product.kind === "unit"} and
              exists (select 1 from ${stockCountItems} where ${stockCountItems.productId} = ${id}))
            as recorded
        `);
        if (history?.recorded) throw new RequestError("A product with recorded stock or a stock purchase cannot change kind.", 409);
      }
      await tx.update(products).set(details).where(eq(products.id, id));
      await tx.delete(productBarcodes).where(eq(productBarcodes.productId, id));
      if (barcodes.length) {
        await tx.insert(productBarcodes).values(barcodes.map((barcode) => ({ barcode, productId: id })));
      }
      if (tagEntries !== undefined) {
        await tx.delete(productTags).where(eq(productTags.productId, id));
        await assignTags(tx, id, tagEntries);
      }
      await tx.insert(catalogueChanges).values({ productId: id, action: "edit", accountId: c.get("viewer").accountId });
    });
    return c.json({ id });
  });

  routes.patch("/:id/status", async (c) => {
    const id = recordId(c.req.param("id"));
    const { active } = await readBody(c);
    if (typeof active !== "boolean") throw new RequestError("Choose an active status.");
    await db.transaction(async (tx) => {
      const [product] = await tx.update(products).set({ active }).where(eq(products.id, id)).returning();
      if (!product) throw new RequestError("Product not found.", 404);
      await tx.insert(catalogueChanges).values({
        productId: id, action: active ? "activate" : "deactivate", accountId: c.get("viewer").accountId,
      });
    });
    return c.json({ id, active });
  });

  routes.get("/:id/changes", async (c) => {
    const id = recordId(c.req.param("id"));
    return c.json(await db.select({
      id: catalogueChanges.id,
      action: catalogueChanges.action,
      recordedAt: catalogueChanges.recordedAt,
      recordedBy: auditActorName(catalogueChanges.actorName),
    }).from(catalogueChanges).where(eq(catalogueChanges.productId, id))
      .orderBy(desc(catalogueChanges.recordedAt), desc(catalogueChanges.id)));
  });

  routes.get("/:id/prices", async (c) => {
    const id = recordId(c.req.param("id"));
    const entries = await db.select({
      price: {
        id: sellingPrices.id,
        amountMinor: sellingPrices.amountMinor,
        effectiveDate: sellingPrices.effectiveDate,
        revision: sellingPrices.revision,
        createdAt: sellingPrices.createdAt,
        createdBy: auditActorName(sellingPrices.actorName),
      },
      correction: {
        priceId: priceCorrections.priceId,
        revision: priceCorrections.revision,
        previousAmountMinor: priceCorrections.previousAmountMinor,
        previousEffectiveDate: priceCorrections.previousEffectiveDate,
        reason: priceCorrections.reason,
        accountId: priceCorrections.accountId,
        correctedAt: priceCorrections.correctedAt,
        correctedBy: auditActorName(priceCorrections.actorName, priceCorrections.correctedBy),
      },
    }).from(products)
      .leftJoin(sellingPrices, and(eq(sellingPrices.productId, products.id), eq(sellingPrices.priceBasis, cataloguePriceBasis(products.kind))))
      .leftJoin(priceCorrections, eq(priceCorrections.priceId, sellingPrices.id))
      .where(eq(products.id, id))
      .orderBy(desc(sellingPrices.effectiveDate), desc(priceCorrections.revision));
    if (!entries.length) throw new RequestError("Product not found.", 404);
    const history = new Map<string, NonNullable<(typeof entries)[number]["price"]> & {
      corrections: NonNullable<(typeof entries)[number]["correction"]>[];
    }>();
    for (const { price, correction } of entries) {
      if (!price) continue;
      const entry = history.get(price.id) ?? { ...price, corrections: [] };
      if (correction) entry.corrections.push(correction);
      history.set(price.id, entry);
    }
    return c.json([...history.values()]);
  });

  routes.post("/:id/prices", async (c) => {
    const productId = recordId(c.req.param("id"));
    const price = readPrice(await readBody(c));
    await db.transaction(async (tx) => {
      await lockInventory(tx);
      const [product] = await tx.select({ kind: products.kind }).from(products).where(eq(products.id, productId));
      if (!product) throw new RequestError("Product not found.", 404);
      await tx.insert(sellingPrices).values({ ...price, productId, basis: product.kind, priceBasis: priceBasisByProductKind[product.kind], accountId: c.get("viewer").accountId });
    });
    return c.json({ id: productId }, 201);
  });

  routes.post("/:id/prices/:priceId/corrections", async (c) => {
    const id = recordId(c.req.param("id"));
    const priceId = recordId(c.req.param("priceId"));
    const body = await readBody(c);
    const price = readPrice(body);
    const reason = readText(body.reason, "Correction reason", 1000);
    await db.transaction(async (tx) => {
      await lockInventory(tx);
      const [product] = await tx.select({ kind: products.kind }).from(products).where(eq(products.id, id));
      if (!product) throw new RequestError("Price entry not found.", 404);
      const target = and(eq(sellingPrices.id, priceId), eq(sellingPrices.productId, id), eq(sellingPrices.priceBasis, priceBasisByProductKind[product.kind]));
      const [previous] = await tx.select().from(sellingPrices).where(target).for("update");
      if (!previous) throw new RequestError("Price entry not found.", 404);
      if (previous.revision !== body.revision) {
        throw new RequestError("This price entry changed. Reload its history and try again.", 409);
      }
      if (price.amountMinor === previous.amountMinor && price.effectiveDate === previous.effectiveDate) {
        throw new RequestError("Change the selling price or effective date.");
      }
      await tx.insert(priceCorrections).values({
        priceId,
        revision: previous.revision,
        previousAmountMinor: previous.amountMinor,
        previousEffectiveDate: previous.effectiveDate,
        reason,
        accountId: c.get("viewer").accountId,
      });
      await tx.update(sellingPrices).set({ ...price, revision: previous.revision + 1 }).where(target);
    });
    return c.json({ id: priceId }, 201);
  });

  return routes;
}
