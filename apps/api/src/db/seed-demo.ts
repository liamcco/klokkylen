import { sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { defaultPourMl, stockAvailability } from "@klokkylen/contracts/catalogue";
import type { StockCountInput } from "@klokkylen/contracts/stock-count-wire";
import type { StockPurchaseInput } from "@klokkylen/contracts/stock-purchase-wire";
import { canPant, recordedReceiptAmount } from "@klokkylen/contracts/stock-purchases";
import { withInventoryTransaction } from "../inventory/transaction";
import { post, savePrice, voidRecord } from "../ledger";
import { productLiquorBottles } from "../liquor/queries";
import { saveStockCount } from "../stock-counts/save";
import { saveStockPurchase } from "../stock-purchases/save";
import { demoCatalogue } from "./demo-catalogue";
import { products, records } from "./schema";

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
    amountMinor: can.sellingPriceMinor, accountId: null,
  }));

  // A miscounted stock count is voided and entered again.
  const counts: (StockCountInput & { effectiveAt: Date; miscounted: boolean })[] = [];
  const deliveries: StockPurchaseInput[] = [];
  // Liquor bottles arrive on Inköp. Each product's bottles are emptied in arrival order.
  const bottles: { productId: string; openedAt: Date | null; emptiedAt: Date | null; poursRemaining: number }[] = [];
  const bottleActions: { bottle: (typeof bottles)[number]; kind: "bottle-opening" | "bottle-emptying"; at: Date; voidReason?: string }[] = [];
  let unrecordedCanSales = 0;
  let refundablePant = 0;

  function countStock(countedAt: Date, opening = false) {
    // A few counts uncover cans that were missed in the reserve.
    const reserveCandidates = cans.filter((can) => can.onHand === can.expectedStock);
    const found = !opening && randomInt(1, 3) === 1
      ? reserveCandidates[randomInt(0, reserveCandidates.length - 1)] : undefined;
    if (found) found.onHand += randomInt(1, 3);

    const items = cans.map((can) => ({
      productId: can.id, quantity: can.onHand, note: can === found ? "Found extra cans in the reserve." : null,
      openingUnitCostMinor: opening ? can.costMinor : null,
    }));
    counts.push({
      effectiveAt: countedAt, partial: true, items, note: null, backdatingReason: "Demo history",
      miscounted: !opening && randomInt(1, 3) === 1,
    });
    for (const can of cans) {
      unrecordedCanSales += Math.max(0, can.expectedStock - can.onHand);
      can.expectedStock = can.onHand;
    }
  }

  function addBottles(drink: (typeof liquors)[number], quantity: number): StockPurchaseInput["lines"][number] {
    for (let index = 0; index < quantity; index++) {
      bottles.push({ productId: drink.id, openedAt: null, emptiedAt: null, poursRemaining: Math.floor(drink.volumeMl / 40) });
    }
    drink.onHand += quantity;
    return {
      productId: drink.id, quantity, unitsPerPack: null, netAmountMinor: quantity * drink.costMinor,
      purchasePriceMinor: null, pantPerCanMinor: null, note: null,
    };
  }

  function isLow(drink: (typeof catalogue)[number]) {
    return drink.kind === "liquor" ? drink.onHand <= 1 : stockAvailability(drink.onHand) !== "In stock";
  }

  function receiveStockPurchase(arrivedAt: Date, lowStock: typeof catalogue) {
    const newLines: StockPurchaseInput["lines"] = [];
    for (const drink of lowStock) {
      const quantity = drink.targetStock - drink.onHand;
      if (drink.kind === "liquor") {
        newLines.push(addBottles(drink, quantity));
        continue;
      }
      newLines.push({
        productId: drink.id, quantity, unitsPerPack: null, netAmountMinor: quantity * drink.costMinor,
        purchasePriceMinor: null, pantPerCanMinor: drink.pantPerCanMinor, note: null,
      });
      drink.onHand += quantity;
      drink.expectedStock += quantity;
    }
    if (!newLines.length) return;
    const pant = newLines.map((line) => ({ ...line, pantMinor: line.pantPerCanMinor === null ? null : canPant(line, line.pantPerCanMinor) }));
    deliveries.push({
      effectiveAt: arrivedAt, supplier: null, lines: newLines,
      pantMinor: null,
      returnedPantMinor: refundablePant,
      receiptTotalMinor: recordedReceiptAmount({ lines: pant }),
      note: "Restock for drinks running low. Retail listings are linked on the receipt lines.",
      backdatingReason: "Demo history",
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

  function pourLiquor(at: Date) {
    const drink = pickAvailable(liquorChoices);
    if (!drink) return;
    const bottle = bottles.find((bottle) => bottle.productId === drink.id && !bottle.emptiedAt);
    if (!bottle) throw new Error("Could not find a present liquor bottle.");
    bottle.poursRemaining--;
    if (!bottle.openedAt) {
      bottleActions.push({ bottle, kind: "bottle-opening", at });
      bottle.openedAt = at;
    }
    if (bottle.poursRemaining === 0) {
      bottleActions.push({ bottle, kind: "bottle-emptying", at });
      bottle.emptiedAt = at;
      drink.onHand--;
    }
  }

  countStock(openingAt, true);
  deliveries.push({
    effectiveAt: openingAt, supplier: null, lines: liquors.map((drink) => addBottles(drink, drink.targetStock)),
    pantMinor: null, returnedPantMinor: 0, receiptTotalMinor: null, note: "Liquor already at Klok.", backdatingReason: "Demo history",
  });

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
        if (bottle) bottleActions.push({ bottle, kind: "bottle-opening", at: at(21, 5), voidReason: "Marked the spare bottle open by mistake." });
      }
    }

    if (stockPurchaseDay === undefined && catalogue.some(isLow)) {
      stockPurchaseDay = day + randomInt(5, 24);
    }
  }

  return {
    catalogue, canPrices, counts, deliveries, bottles, bottleActions, unrecordedCanSales,
  };
}

async function seedDemo(db: PostgresJsDatabase, firstDay: number) {
  const data = generateHistory(firstDay);
  await withInventoryTransaction(db, async (tx) => {
    await tx.execute(sql`lock table ${products}, ${records} in share row exclusive mode`);
    const [result] = await tx.execute<{ hasInventory: boolean }>(sql`
      select exists (select 1 from ${products}) or exists (select 1 from ${records}) as "hasInventory"
    `);
    if (result?.hasInventory) throw new Error("Demo seed requires an empty Klokkylen database.");

    await tx.insert(products).values(data.catalogue.map(({ id, name, kind, shelf, container, volumeMl, alcoholByVolume, imageUrl, source, costMinor }) =>
      ({ id, name, kind, shelf, container, volumeMl, alcoholByVolume, imageUrl, productUrl: source, defaultPurchasePriceMinor: costMinor, pourMl: kind === "liquor" ? defaultPourMl : null, minLevel: kind === "unit" ? 10 : null, parLevel: kind === "unit" ? 30 : null })));
    for (const price of data.canPrices) await savePrice(tx, price);
    // Records post in the order they happened, so nothing is re-posted. A bottle's arrival, on an Inköp, comes before
    // the actions on it, and each product's bottles arrived in the same order as the generated ones.
    const bottleIds = new Map<(typeof data.bottles)[number], string>();
    async function bottleId(bottle: (typeof data.bottles)[number]) {
      if (!bottleIds.has(bottle)) {
        const posted = await productLiquorBottles(tx, bottle.productId);
        data.bottles.filter(({ productId }) => productId === bottle.productId)
          .forEach((generated, index) => { if (posted[index]) bottleIds.set(generated, posted[index].id); });
      }
      return bottleIds.get(bottle)!;
    }
    const saves = [
      ...data.deliveries.map((delivery) => ({ at: delivery.effectiveAt, save: () => saveStockPurchase(tx, delivery, null) })),
      ...data.counts.map(({ miscounted, ...count }) => ({ at: count.effectiveAt, save: async () => {
        if (miscounted) {
          const [first, ...rest] = count.items;
          const misread = { ...count, items: [{ ...first!, quantity: first!.quantity + 2 }, ...rest] };
          const recordId = await saveStockCount(tx, misread, null);
          await voidRecord(tx, { recordId, reason: "Miscounted the first drink.", accountId: null });
        }
        await saveStockCount(tx, count, null);
      } })),
      ...data.bottleActions.map(({ bottle, kind, at, voidReason }) => ({ at, save: async () => {
        const { id } = await post(tx, {
          kind, effectiveAt: at, backdatingReason: "Demo history", note: null, accountId: null,
          lines: [{ productId: bottle.productId, quantity: 0, unitCostMinor: 0, bottleId: await bottleId(bottle), note: null }],
        });
        if (voidReason) await voidRecord(tx, { recordId: id, reason: voidReason, accountId: null });
      } })),
    ].sort((a, b) => a.at.valueOf() - b.at.valueOf());
    for (const { save } of saves) await save();

    // These late entries exercise replay against the already saved history.
    const unit = data.catalogue.find((drink) => drink.kind === "unit")!;
    const liquor = data.catalogue.find((drink) => drink.kind === "liquor")!;
    const present = (await productLiquorBottles(tx, liquor.id)).find((bottle) => bottle.remainingMl > 0)!;
    const recent = new Date(firstDay + (days - 1) * dayMs + 12 * hourMs);
    await post(tx, {
      kind: "waste", effectiveAt: new Date(firstDay + 2 * dayMs), backdatingReason: "Receipt found later",
      note: "A broken can discovered after the count.", accountId: null, wasteReason: "broken",
      lines: [{ productId: unit.id, quantity: 1, unitCostMinor: null, note: null }],
    });
    await post(tx, {
      kind: "representation", effectiveAt: recent, backdatingReason: "Demo history", note: "Drinks for a club event.", accountId: null,
      lines: [{ productId: unit.id, quantity: 2, unitCostMinor: null, note: null }],
    });
    await saveStockCount(tx, {
      effectiveAt: recent, partial: true, items: [], bottles: [{ bottleId: present.id, remainingMl: Math.round(present.volumeMl * 0.6) }],
      note: "Estimated bottle fill.", backdatingReason: "Demo history",
    }, null);
  });

  console.log(`Seeded ${days} days with ${data.catalogue.length} products, ${data.deliveries.length} stockPurchases, ${data.counts.length} stock counts, and ${data.bottles.length} liquor bottles.`);
  console.log(`${data.unrecordedCanSales} unrecorded can sales, ${data.counts.filter(({ miscounted }) => miscounted).length} voided stock counts, and ${data.bottleActions.length} liquor bottle actions.`);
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
