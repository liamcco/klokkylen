import { afterAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { createApp } from "../app";
import { signedInAsAdmin } from "../auth/test-access";
import type { InventoryTransaction } from "../inventory/transaction";
import { balanceAt, currentBalances, LedgerError, post, productMovements, type RecordToPost } from ".";

// Random sequences of records are posted through the ledger, then every product's movements, cached balance and
// balance at random times are compared with a naive replay of the accepted records from scratch.

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
const db = client ? drizzle({ client }) : undefined;
const app = createApp(client, signedInAsAdmin);
const propertyTest = test.skipIf(!client);
afterAll(async () => client?.end());

const sequences = 12;
const recordsPerSequence = 18;
const productsPerSequence = 3;
const minuteMs = 60_000;

function random(seed: number) {
  let state = seed >>> 0;
  return (min: number, max: number) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const fraction = ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    return min + Math.floor(fraction * (max - min + 1));
  };
}

async function registerProduct() {
  const response = await app.request("/api/products", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Ledger property " + crypto.randomUUID(), kind: "unit", container: "can", shelf: "beer", barcodes: [],
      initialPrice: { amountMinor: 2500, effectiveDate: "2025-01-01" },
    }),
  });
  expect(response.status).toBe(201);
  return (await response.json() as { id: string }).id;
}

class Rollback extends Error {}

/**
 * Runs against the ledger inside one inventory transaction and discards it afterwards. The other suites'
 * stock and Historik queries recalculate per product, so hundreds of random records would slow them down.
 */
async function rolledBack(check: (tx: InventoryTransaction) => Promise<void>) {
  await db!.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(2032627381)`);
    await check(tx);
    throw new Rollback();
  }).catch((error: unknown) => {
    if (!(error instanceof Rollback)) throw error;
  });
}

type Accepted = { order: number; record: RecordToPost };
type Expected = { quantity: number; unitCostMinor: number; balanceAfter: number; averageCostAfterMinor: number; at: number };

/** The stock rule from scratch: arrivals average their cost into what is on hand. */
function naiveReplay(accepted: Accepted[], productId: string): Expected[] {
  const movements = accepted
    .flatMap(({ order, record }) => record.lines.map((line, sequence) => ({ ...line, order, sequence, at: record.effectiveAt.valueOf() })))
    .filter((line) => line.productId === productId)
    .sort((a, b) => a.at - b.at || a.order - b.order || a.sequence - b.sequence);
  let balance = 0;
  let average = 0;
  return movements.map(({ quantity, unitCostMinor, at }) => {
    if (quantity > 0) average = balance <= 0 ? unitCostMinor : (balance * average + quantity * unitCostMinor) / (balance + quantity);
    balance += quantity;
    return { quantity, unitCostMinor, balanceAfter: balance, averageCostAfterMinor: average, at };
  });
}

function expectClose(actual: number, expected: number, label: string) {
  expect(Math.abs(actual - expected), `${label}: ${actual} vs ${expected}`).toBeLessThan(1e-6);
}

propertyTest("records posted in quick succession at the same effective time keep their posting order", async () => {
  const productId = await registerProduct();
  const effectiveAt = new Date(Date.now() - minuteMs);
  await rolledBack(async (tx) => {
    for (let index = 0; index < 20; index++) {
      await post(tx, { kind: "stock-purchase", effectiveAt, note: null, accountId: null, lines: [{ productId, quantity: 1, unitCostMinor: index, note: null }] });
    }
    const movements = await productMovements(tx, productId);
    expect(movements.map(({ balanceAfter, unitCostMinor }) => [balanceAfter, unitCostMinor]))
      .toEqual(Array.from({ length: 20 }, (_, index) => [index + 1, index]));
    expect(movements.every(({ recordedAt }, index) => index === 0 || recordedAt > movements[index - 1]!.recordedAt)).toBe(true);
  });
});

propertyTest("posted running balances, average costs and cached balances match a naive replay", async () => {
  for (let run = 0; run < sequences; run++) {
    const seed = 87_000 + run;
    const next = random(seed);
    const productIds = await Promise.all(Array.from({ length: productsPerSequence }, registerProduct));
    const start = Date.now() - 30 * 24 * 60 * minuteMs;
    await rolledBack(async (tx) => {
      const accepted: Accepted[] = [];
      let clock = 0;

      for (let order = 0; order < recordsPerSequence; order++) {
        // Mostly later than the last record, sometimes at the same minute, sometimes earlier.
        clock = Math.max(0, clock + next(-3, 8));
        const lines = Array.from({ length: next(1, 3) }, () => {
          const quantity = next(1, 40);
          return {
            productId: productIds[next(0, productsPerSequence - 1)]!,
            quantity,
            unitCostMinor: next(0, 3) === 0 ? next(0, 5000) / quantity : next(500, 1500),
            note: null,
          };
        });
        const record: RecordToPost = {
          kind: "stock-purchase", effectiveAt: new Date(start + clock * minuteMs), note: null, accountId: null, lines,
        };
        const backdated = accepted.some(({ record: earlier }) => earlier.effectiveAt > record.effectiveAt &&
          earlier.lines.some((line) => lines.some(({ productId }) => productId === line.productId)));

        // A savepoint per record, so a rejected record leaves the sequence intact.
        const result = await tx.transaction((savepoint) => post(savepoint, record)).catch((error: unknown) => error);
        if (backdated) {
          expect(result, `seed ${seed}, record ${order}`).toBeInstanceOf(LedgerError);
          expect((result as LedgerError).code).toBe("BACKDATED_RECORD");
        } else {
          if (result instanceof Error) throw new Error(`seed ${seed}, record ${order}: ${result.message}`);
          accepted.push({ order, record });
        }
      }

      const cached = await currentBalances(tx, productIds);
      for (const productId of productIds) {
        const expected = naiveReplay(accepted, productId);
        const actual = await productMovements(tx, productId);
        const label = `seed ${seed}, product ${productIds.indexOf(productId)}`;
        expect(actual.map(({ quantity, balanceAfter }) => [quantity, balanceAfter]), label)
          .toEqual(expected.map(({ quantity, balanceAfter }) => [quantity, balanceAfter]));
        actual.forEach((movement, index) => {
          expectClose(movement.unitCostMinor, expected[index]!.unitCostMinor, `${label}, movement ${index} cost`);
          expectClose(movement.averageCostAfterMinor, expected[index]!.averageCostAfterMinor, `${label}, movement ${index} average`);
        });

        const last = expected.at(-1) ?? { balanceAfter: 0, averageCostAfterMinor: 0 };
        expect(cached.get(productId)!.balance, label).toBe(last.balanceAfter);
        expectClose(cached.get(productId)!.averageCostMinor, last.averageCostAfterMinor, `${label}, cached average`);

        for (let probe = 0; probe < 3; probe++) {
          const at = start + next(-1, clock + 1) * minuteMs + next(0, 1) * 30_000;
          const through = expected.filter((movement) => movement.at <= at).at(-1);
          expect((await balanceAt(tx, productId, new Date(at))).balance, `${label}, balance at ${at}`).toBe(through?.balanceAfter ?? 0);
        }
      }
    });
  }
}, 60_000);
