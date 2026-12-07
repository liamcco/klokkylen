import { sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { recordedReceiptAmount } from "../../../../shared/shipments";
import { demoCatalogue } from "./demo-catalogue";
import {
  liquorBottleHistory, liquorBottles, liquorOpeningStock, products, sellingPrices,
  shipmentAudit, shipmentLines, shipments, stockCountItems, stockCounts,
} from "./schema";

const dayMs = 86_400_000;
const hourMs = 3_600_000;
const days = 365;
const markupMinor = 200;
const canSalesByWeekday = [[0, 2], [0, 4], [9, 15], [12, 18], [13, 19], [3, 8], [0, 3]] as const;
const liquorPoursByWeekday = [[0, 1], [0, 2], [2, 7], [5, 10], [7, 13], [0, 7], [0, 3]] as const;

function generateHistory(firstDay: number) {
  const openingAt = new Date(firstDay + 8 * hourMs);
  let state = 20261207;
  function randomInt(min: number, max: number) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return min + Math.floor(state / 2 ** 32 * (max - min + 1));
  }

  const catalogue = demoCatalogue.map((drink) => ({
    ...drink,
    id: crypto.randomUUID(),
    onHand: drink.kind === "unit" ? Math.floor(drink.targetStock * 0.8) : 0,
  }));
  const cans = catalogue.filter(({ kind }) => kind === "unit");
  const liquors = catalogue.filter(({ kind }) => kind === "liquor");
  const canPrices = cans.map((can) => ({
    productId: can.id, effectiveDate: new Date(firstDay).toISOString().slice(0, 10),
    amountMinor: can.costMinor + markupMinor, createdAt: openingAt.toISOString(),
  }));

  const counts: (typeof stockCounts.$inferInsert)[] = [];
  const items: (typeof stockCountItems.$inferInsert)[] = [];
  const deliveries: (typeof shipments.$inferInsert)[] = [];
  const lines: (typeof shipmentLines.$inferInsert)[] = [];
  const audits: (typeof shipmentAudit.$inferInsert)[] = [];
  const bottles: (typeof liquorBottles.$inferSelect)[] = [];
  const bottleHistory: (typeof liquorBottleHistory.$inferInsert)[] = [];
  const poursRemaining = new Map<string, number>();
  const partyDates: string[] = [];
  let totalCanSales = 0;
  let refundablePant = 0;

  function countStock(countedAt: Date, opening = false) {
    const id = crypto.randomUUID();
    counts.push({ id, countedAt, savedAt: countedAt });
    items.push(...cans.map((can) => ({
      countId: id, productId: can.id, quantity: can.onHand,
      openingUnitCostMinor: opening ? can.costMinor : null,
    })));
  }

  function addBottles(drink: (typeof liquors)[number], quantity: number, arrivedAt: Date,
    shipmentId: string | null = null, shipmentLineId: string | null = null) {
    for (let index = 0; index < quantity; index++) {
      const id = crypto.randomUUID();
      bottles.push({
        id, productId: drink.id, shipmentId, shipmentLineId, arrivedAt,
        openedAt: null, emptiedAt: null, costMinor: drink.costMinor, removedAt: null, revision: 0,
      });
      poursRemaining.set(id, Math.floor(drink.volumeMl / 40));
    }
    drink.onHand += quantity;
  }

  function receiveShipment(arrivedAt: Date) {
    const id = crypto.randomUUID();
    const newLines: (typeof shipmentLines.$inferInsert & { id: string; pantMinor: number | null })[] = [];
    const values = [];
    for (const drink of catalogue) {
      const quantity = drink.targetStock - drink.onHand;
      if (quantity === 0) continue;

      const line = {
        id: crypto.randomUUID(), shipmentId: id, position: newLines.length,
        productId: drink.id, quantity, netAmountMinor: quantity * drink.costMinor,
        pantMinor: drink.pantPerCanMinor === null ? null : quantity * drink.pantPerCanMinor,
        note: drink.source,
      };
      newLines.push(line);
      if (drink.kind === "liquor") {
        addBottles(drink, quantity, arrivedAt, id, line.id);
      } else {
        values.push({
          productId: drink.id, at: arrivedAt.toISOString(), quantity: drink.onHand,
          purchaseValueMinor: drink.onHand * drink.costMinor,
          sellingValueMinor: drink.onHand * (drink.costMinor + markupMinor),
        });
        drink.onHand += quantity;
      }
    }
    if (!newLines.length) return;

    deliveries.push({
      id, arrivedAt, savedAt: arrivedAt,
      pantMinor: newLines.reduce((total, line) => total + (line.pantMinor ?? 0), 0),
      returnedPantMinor: refundablePant,
      receiptTotalMinor: recordedReceiptAmount({ lines: newLines }),
      receiptNote: "Demo weekly restock. Retail listings are linked on the receipt lines.",
    });
    lines.push(...newLines);
    audits.push({
      shipmentId: id, revision: 1, reason: "Shipment entered", recordedAt: arrivedAt,
      previousInventory: { values, counts: [] },
    });
    refundablePant = 0;
  }

  // The restock targets also weight demand toward the most popular drinks.
  const canChoices = cans.flatMap((can) => Array<typeof can>(can.targetStock).fill(can));
  const liquorChoices = liquors.flatMap((drink) => Array<typeof drink>(drink.targetStock).fill(drink));
  function pickAvailable(choices: typeof catalogue) {
    const available = choices.filter(({ onHand }) => onHand > 0);
    const drink = available[randomInt(0, available.length - 1)];
    if (!drink) throw new Error("Demo demand exceeds available stock.");
    return drink;
  }

  function pourLiquor(at: Date) {
    const drink = pickAvailable(liquorChoices);
    const bottle = bottles.find((bottle) => bottle.productId === drink.id && !bottle.emptiedAt);
    if (!bottle) throw new Error("Could not find a present liquor bottle.");
    const remaining = poursRemaining.get(bottle.id)! - 1;
    poursRemaining.set(bottle.id, remaining);

    if (!bottle.openedAt || remaining === 0) {
      const action = remaining === 0 ? "empty" : "open";
      bottleHistory.push({
        bottleId: bottle.id, revision: ++bottle.revision, action, recordedAt: at,
        previous: { openedAt: bottle.openedAt?.toISOString() ?? null, emptiedAt: null, costMinor: bottle.costMinor },
      });
      if (action === "open") {
        bottle.openedAt = at;
      } else {
        bottle.emptiedAt = at;
        drink.onHand--;
      }
    }
  }

  countStock(openingAt, true);
  for (const drink of liquors) addBottles(drink, drink.targetStock, openingAt);

  for (let day = 0; day < days; day++) {
    const date = firstDay + day * dayMs;
    const at = (hour: number, minute = 0) => new Date(date + (hour * 60 + minute) * 60_000);
    const weekday = at(0).getUTCDay();
    const party = weekday === 5 && ((day >= 110 && day < 117) || (day >= 285 && day < 292));

    if (weekday === 1) receiveShipment(at(12));
    const [minSales, maxSales] = canSalesByWeekday[weekday]!;
    const sales = party ? 100 : randomInt(minSales, maxSales);
    if (party) partyDates.push(at(0).toISOString().slice(0, 10));
    for (let sold = 0; sold < sales; sold++) {
      const can = pickAvailable(canChoices);
      can.onHand--;
      if (randomInt(1, 5) !== 1) refundablePant += can.pantPerCanMinor ?? 0;
    }
    totalCanSales += sales;

    const [minPours, maxPours] = liquorPoursByWeekday[weekday]!;
    const pours = party ? randomInt(90, 105) : randomInt(minPours, maxPours);
    for (let pour = 0; pour < pours; pour++) pourLiquor(at(party ? 19 : 17, pour));
    countStock(at(21));
  }

  return {
    catalogue, canPrices, counts, items, deliveries, lines, audits, bottles, bottleHistory,
    liquorOpening: liquors.map((drink) => ({ productId: drink.id, recordedAt: openingAt })),
    partyDates, totalCanSales,
  };
}

async function seedDemo(db: PostgresJsDatabase, firstDay: number) {
  const data = generateHistory(firstDay);
  await db.transaction(async (tx) => {
    await tx.execute(sql`lock table ${products}, ${stockCounts}, ${shipments} in share row exclusive mode`);
    const [result] = await tx.execute<{ hasInventory: boolean }>(sql`
      select exists (select 1 from ${products}) or exists (select 1 from ${stockCounts})
        or exists (select 1 from ${shipments}) as "hasInventory"
    `);
    if (result?.hasInventory) throw new Error("Demo seed requires an empty Klokkylen database.");

    await tx.insert(products).values(data.catalogue.map(({ id, name, kind, shelf, container, volumeMl, alcoholByVolume }) =>
      ({ id, name, kind, shelf, container, volumeMl, alcoholByVolume })));
    await tx.insert(sellingPrices).values(data.canPrices);
    await tx.insert(stockCounts).values(data.counts);
    for (let index = 0; index < data.items.length; index += 1000) {
      await tx.insert(stockCountItems).values(data.items.slice(index, index + 1000));
    }
    await tx.insert(shipments).values(data.deliveries);
    await tx.insert(shipmentLines).values(data.lines);
    await tx.insert(shipmentAudit).values(data.audits);
    await tx.insert(liquorOpeningStock).values(data.liquorOpening);
    await tx.insert(liquorBottles).values(data.bottles);
    await tx.insert(liquorBottleHistory).values(data.bottleHistory);
  });

  console.log(`Seeded ${days} days with ${data.catalogue.length} products, ${data.deliveries.length} shipments, ${data.counts.length} stock counts, and ${data.bottles.length} liquor bottles.`);
  console.log(`${data.totalCanSales} inferred can sales, including 100 each on ${data.partyDates.join(" and ")}.`);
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
