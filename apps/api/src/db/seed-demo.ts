import { sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { stockAvailability } from "@klokkylen/contracts/catalogue";
import { recordedReceiptAmount } from "@klokkylen/contracts/stock-purchases";
import { demoCatalogue } from "./demo-catalogue";
import {
  liquorBottleHistory, liquorBottles, liquorOpeningStock, products, sellingPrices,
  stockPurchaseAudit, stockPurchaseLines, stockPurchases, stockCountCorrections, stockCountItems, stockCounts,
} from "./schema";

const dayMs = 86_400_000;
const hourMs = 3_600_000;
const days = 365;
const markupMinor = 200;

function generateHistory(firstDay: number) {
  const openingAt = new Date(firstDay + 8 * hourMs);
  let state = 20261207;
  function randomInt(min: number, max: number) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return min + Math.floor(state / 2 ** 32 * (max - min + 1));
  }

  const catalogue = demoCatalogue.map((drink) => {
    const openingStock = drink.kind === "unit" ? Math.floor(drink.targetStock * 0.8) : 0;
    return {
      ...drink,
      id: crypto.randomUUID(),
      onHand: openingStock,
      expectedStock: openingStock,
      sellingPriceMinor: Math.ceil((drink.costMinor + markupMinor) / 100) * 100,
    };
  });
  const cans = catalogue.filter(({ kind }) => kind === "unit");
  const liquors = catalogue.filter(({ kind }) => kind === "liquor");
  const canPrices = cans.map((can) => ({
    productId: can.id, effectiveDate: new Date(firstDay).toISOString().slice(0, 10),
    priceBasis: "per-container" as const, amountMinor: can.sellingPriceMinor, createdAt: openingAt.toISOString(),
  }));

  const counts: (typeof stockCounts.$inferInsert)[] = [];
  const items: (typeof stockCountItems.$inferInsert)[] = [];
  const countCorrections: (typeof stockCountCorrections.$inferInsert)[] = [];
  const deliveries: (typeof stockPurchases.$inferInsert)[] = [];
  const lines: (typeof stockPurchaseLines.$inferInsert)[] = [];
  const audits: (typeof stockPurchaseAudit.$inferInsert)[] = [];
  const bottles: (typeof liquorBottles.$inferSelect)[] = [];
  const bottleHistory: (typeof liquorBottleHistory.$inferInsert)[] = [];
  const poursRemaining = new Map<string, number>();
  let inferredCanSales = 0;
  let refundablePant = 0;

  function countStock(countedAt: Date, opening = false) {
    const id = crypto.randomUUID();
    counts.push({ id, countedAt, savedAt: countedAt });
    // A few counts uncover cans that were missed in the reserve.
    const reserveCandidates = cans.filter((can) => can.onHand === can.expectedStock);
    const found = !opening && randomInt(1, 3) === 1
      ? reserveCandidates[randomInt(0, reserveCandidates.length - 1)] : undefined;
    if (found) found.onHand += randomInt(1, 3);

    const misread = !opening && randomInt(1, 3) === 1 ? cans[randomInt(0, cans.length - 1)] : undefined;
    for (const can of cans) {
      const note = can === found ? "Found extra cans in the reserve." : null;
      items.push({
        countId: id, productId: can.id, quantity: can.onHand, note,
        openingUnitCostMinor: opening ? can.costMinor : null,
        revision: can === misread ? 2 : 1,
      });
      if (can === misread) {
        countCorrections.push({
          countId: id, productId: can.id, revision: 1, previousQuantity: can.onHand + randomInt(1, 3),
          previousOpeningUnitCostMinor: null, previousNote: note,
          correctedAt: new Date(countedAt.getTime() + hourMs / 2),
        });
      }
      inferredCanSales += Math.max(0, can.expectedStock - can.onHand);
      can.expectedStock = can.onHand;
    }
  }

  function addBottles(drink: (typeof liquors)[number], quantity: number, arrivedAt: Date,
    stockPurchaseId: string | null = null, stockPurchaseLineId: string | null = null) {
    for (let index = 0; index < quantity; index++) {
      const id = crypto.randomUUID();
      bottles.push({
        id, productId: drink.id, stockPurchaseId, stockPurchaseLineId, arrivedAt, accountId: null,
        origin: stockPurchaseId ? "stock-purchase" : "opening-stock", actorName: null, removedStockPurchaseLineId: null,
        openedAt: null, emptiedAt: null, costMinor: drink.costMinor, removedAt: null, revision: 0,
      });
      poursRemaining.set(id, Math.floor(drink.volumeMl / 40));
    }
    drink.onHand += quantity;
  }

  function isLow(drink: (typeof catalogue)[number]) {
    return drink.kind === "liquor" ? drink.onHand <= 1 : stockAvailability(drink.onHand) !== "In stock";
  }

  function receiveStockPurchase(arrivedAt: Date, lowStock: typeof catalogue) {
    const id = crypto.randomUUID();
    const newLines: (typeof stockPurchaseLines.$inferInsert & { id: string; pantMinor: number | null })[] = [];
    const values = [];
    for (const drink of lowStock) {
      const quantity = drink.targetStock - drink.onHand;

      const line = {
        id: crypto.randomUUID(), stockPurchaseId: id, position: newLines.length,
        productId: drink.id, quantity, netAmountMinor: quantity * drink.costMinor,
        pantMinor: drink.pantPerCanMinor === null ? null : quantity * drink.pantPerCanMinor,
      };
      newLines.push(line);
      if (drink.kind === "liquor") {
        addBottles(drink, quantity, arrivedAt, id, line.id);
      } else {
        values.push({
          productId: drink.id, at: arrivedAt.toISOString(), quantity: drink.expectedStock,
          purchaseValueMinor: drink.expectedStock * drink.costMinor,
          sellingValueMinor: drink.expectedStock * drink.sellingPriceMinor,
        });
        drink.onHand += quantity;
        drink.expectedStock += quantity;
      }
    }
    deliveries.push({
      id, arrivedAt, savedAt: arrivedAt,
      pantMinor: newLines.reduce((total, line) => total + (line.pantMinor ?? 0), 0),
      returnedPantMinor: refundablePant,
      receiptTotalMinor: recordedReceiptAmount({ lines: newLines }),
      receiptNote: "Restock for drinks running low. Retail listings are linked on the receipt lines.",
    });
    lines.push(...newLines);
    audits.push({
      stockPurchaseId: id, revision: 1, reason: "Stock purchase entered", recordedAt: arrivedAt,
      previousInventory: { values, counts: [] },
    });
    refundablePant = 0;
  }

  // The restock targets also weight demand toward the most popular drinks.
  const canChoices = cans.flatMap((can) => Array<typeof can>(can.targetStock).fill(can));
  const liquorChoices = liquors.flatMap((drink) => Array<typeof drink>(drink.targetStock).fill(drink));
  function pickAvailable(choices: typeof catalogue) {
    const available = choices.filter(({ onHand }) => onHand > 0);
    return available.length ? available[randomInt(0, available.length - 1)] : undefined;
  }

  function recordBottleAction(bottle: (typeof bottles)[number], action: (typeof bottleHistory)[number]["action"],
    at: Date, reason?: string) {
    bottleHistory.push({
      bottleId: bottle.id, revision: ++bottle.revision, action, recordedAt: at, reason,
      previous: {
        openedAt: bottle.openedAt?.toISOString() ?? null,
        emptiedAt: bottle.emptiedAt?.toISOString() ?? null,
        costMinor: bottle.costMinor,
      },
    });
  }

  function pourLiquor(at: Date) {
    const drink = pickAvailable(liquorChoices);
    if (!drink) return;
    const bottle = bottles.find((bottle) => bottle.productId === drink.id && !bottle.emptiedAt);
    if (!bottle) throw new Error("Could not find a present liquor bottle.");
    const remaining = poursRemaining.get(bottle.id)! - 1;
    poursRemaining.set(bottle.id, remaining);

    if (!bottle.openedAt) {
      recordBottleAction(bottle, "open", at);
      bottle.openedAt = at;
    }
    if (remaining === 0) {
      recordBottleAction(bottle, "empty", at);
      bottle.emptiedAt = at;
      drink.onHand--;
    }
  }

  countStock(openingAt, true);
  for (const drink of liquors) addBottles(drink, drink.targetStock, openingAt);

  let month = -1;
  let countDays: number[] = [];
  let sessionsThisWeek = 0;
  let stockPurchaseDay: number | undefined;
  for (let day = 0; day < days; day++) {
    const date = firstDay + day * dayMs;
    const at = (hour: number, minute = 0) => new Date(date + (hour * 60 + minute) * 60_000);
    const weekday = at(0).getUTCDay();
    const party = weekday === 5 && ((day >= 110 && day < 117) || (day >= 285 && day < 292));

    if (at(0).getUTCMonth() !== month) {
      month = at(0).getUTCMonth();
      countDays = [randomInt(3, 15)];
      if (randomInt(1, 2) === 1) countDays.push(randomInt(18, 28));
    }

    if (stockPurchaseDay === day) {
      const lowStock = catalogue.filter(isLow);
      if (lowStock.length) receiveStockPurchase(at(12), lowStock);
      stockPurchaseDay = undefined;
    }

    // Quiet weeks may have no sessions. Busy weeks have larger groups as well as more sessions.
    if (day === 0 || weekday === 1) sessionsThisWeek = randomInt(0, 4);
    const session = party || randomInt(1, 7) <= sessionsThisWeek;
    const sales = party ? randomInt(45, 65) : session ? randomInt(2, 3 + sessionsThisWeek * 4) : 0;
    for (let sold = 0; sold < sales; sold++) {
      const can = pickAvailable(canChoices);
      if (!can) break;
      can.onHand--;
      if (randomInt(1, 5) !== 1) refundablePant += can.pantPerCanMinor ?? 0;
    }
    const pours = party ? randomInt(45, 65) : session ? randomInt(0, sessionsThisWeek * 2) : 0;
    for (let pour = 0; pour < pours; pour++) pourLiquor(at(party ? 19 : 17, pour));

    if (day > 0 && countDays.includes(at(0).getUTCDate())) {
      countStock(at(21));
      if (randomInt(1, 4) === 1) {
        const bottle = bottles.find(({ openedAt }) => !openedAt);
        if (bottle) {
          recordBottleAction(bottle, "open", at(21, 5));
          bottle.openedAt = at(21, 5);
          recordBottleAction(bottle, "reverse-opening", at(21, 15), "Marked the spare bottle open by mistake.");
          bottle.openedAt = null;
        }
      }
    }

    if (stockPurchaseDay === undefined && catalogue.some(isLow)) {
      stockPurchaseDay = day + randomInt(5, 24);
    }
  }

  return {
    catalogue, canPrices, counts, items, countCorrections, deliveries, lines, audits, bottles, bottleHistory,
    liquorOpening: liquors.map((drink) => ({ productId: drink.id, recordedAt: openingAt })),
    inferredCanSales,
  };
}

async function seedDemo(db: PostgresJsDatabase, firstDay: number) {
  const data = generateHistory(firstDay);
  await db.transaction(async (tx) => {
    await tx.execute(sql`lock table ${products}, ${stockCounts}, ${stockPurchases} in share row exclusive mode`);
    const [result] = await tx.execute<{ hasInventory: boolean }>(sql`
      select exists (select 1 from ${products}) or exists (select 1 from ${stockCounts})
        or exists (select 1 from ${stockPurchases}) as "hasInventory"
    `);
    if (result?.hasInventory) throw new Error("Demo seed requires an empty Klokkylen database.");

    await tx.insert(products).values(data.catalogue.map(({ id, name, kind, shelf, container, volumeMl, alcoholByVolume, imageUrl, source, costMinor }) =>
      ({ id, name, kind, shelf, container, volumeMl, alcoholByVolume, imageUrl, productUrl: source, defaultPurchasePriceMinor: costMinor })));
    await tx.insert(sellingPrices).values(data.canPrices);
    await tx.insert(stockCounts).values(data.counts);
    await tx.insert(stockCountItems).values(data.items);
    if (data.countCorrections.length) await tx.insert(stockCountCorrections).values(data.countCorrections);
    if (data.deliveries.length) {
      await tx.insert(stockPurchases).values(data.deliveries);
      await tx.insert(stockPurchaseLines).values(data.lines);
      await tx.insert(stockPurchaseAudit).values(data.audits);
    }
    await tx.insert(liquorOpeningStock).values(data.liquorOpening);
    await tx.insert(liquorBottles).values(data.bottles);
    if (data.bottleHistory.length) await tx.insert(liquorBottleHistory).values(data.bottleHistory);
  });

  console.log(`Seeded ${days} days with ${data.catalogue.length} products, ${data.deliveries.length} stockPurchases, ${data.counts.length} stock counts, and ${data.bottles.length} liquor bottles.`);
  console.log(`${data.inferredCanSales} inferred can sales, ${data.countCorrections.length} stock count corrections, and ${data.bottleHistory.length} liquor bottle history entries.`);
}

const databaseUrl = process.env.DEMO_DATABASE_URL;
if (!databaseUrl) throw new Error("Set DEMO_DATABASE_URL to an empty, migrated PostgreSQL database.");

const today = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Europe/Oslo" }).format(new Date());
const firstDay = Date.parse(today + "T00:00:00Z") - days * dayMs;
const client = postgres(databaseUrl, { max: 1, connect_timeout: 5 });
try {
  await seedDemo(drizzle({ client }), firstDay);
} finally {
  await client.end();
}
