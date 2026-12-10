import { afterAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { backdatingReasonAfterMs } from "@klokkylen/contracts/ledger";
import { createApp } from "../app";
import { signedInAsAdmin } from "../auth/test-access";
import type { InventoryTransaction } from "../inventory/transaction";
import {
  balanceAt, currentBalances, LedgerError, post, productMovements, voidRecord, type PostedRecord, type RecordToPost,
} from ".";

// Random sequences of Inköp and full and partial stock counts are posted, backdated and voided through the ledger,
// then every product's movements, cached balance and balance at random times are compared with a naive replay of the
// saved records from scratch, and the balance after each count with what was counted.

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
const db = client ? drizzle({ client }) : undefined;
const app = createApp(client, signedInAsAdmin);
const propertyTest = test.skipIf(!client);
afterAll(async () => client?.end());

const sequences = 12;
const writesPerSequence = 30;
const productsPerSequence = 3;
const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;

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

type Accepted = { order: number; id: string; record: RecordToPost & { effectiveAt: Date }; voided: boolean };
type Expected = {
  recordId: string; quantity: number; unitCostMinor: number; balanceAfter: number; averageCostAfterMinor: number; at: number;
  counted: number | null;
};

/**
 * The stock rule from scratch: the saved records' lines in order of effective time, then counts after arrivals, then
 * saving order, then line. Arrivals average their cost into what is on hand. A count moves the difference to what was
 * counted; a surplus is valued at the average cost once anything has arrived, else at the line's cost, else 0.
 * Voided records are left out.
 */
function naiveReplay(accepted: Accepted[], productId: string): Expected[] {
  const movements = accepted
    .filter(({ voided }) => !voided)
    .flatMap(({ order, id, record }) => record.lines.map((line, sequence) => ({
      ...line, kind: record.kind, recordId: id, order, sequence, at: record.effectiveAt.valueOf(),
    })))
    .filter((line) => line.productId === productId)
    .sort((a, b) => a.at - b.at || Number(a.kind === "stock-count") - Number(b.kind === "stock-count") ||
      a.order - b.order || a.sequence - b.sequence);
  let balance = 0;
  let average = 0;
  return movements.map(({ kind, recordId, quantity: stated, unitCostMinor: statedCost, at }) => {
    const counted = kind === "stock-count" ? stated : null;
    // Waste and Representation take the stated quantity out at the average cost on hand.
    const outgoing = kind === "waste" || kind === "representation";
    const quantity = counted !== null ? counted - balance : outgoing ? -stated : stated;
    // Without stock, an average above 0 is the one kept from earlier arrivals; an average of 0 counts as none yet.
    const averageKnown = balance > 0 || average > 0;
    const unitCostMinor = outgoing ? average
      : counted === null ? statedCost ?? 0
      : quantity <= 0 || averageKnown ? average : statedCost ?? 0;
    if (quantity > 0) average = balance <= 0 ? unitCostMinor : (balance * average + quantity * unitCostMinor) / (balance + quantity);
    balance += quantity;
    return { recordId, quantity, unitCostMinor, balanceAfter: balance, averageCostAfterMinor: average, at, counted };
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
      await post(tx, {
        kind: "stock-purchase", effectiveAt, backdatingReason: null, note: null, accountId: null,
        lines: [{ productId, quantity: 1, unitCostMinor: index, note: null }],
      });
    }
    const movements = await productMovements(tx, productId);
    expect(movements.map(({ balanceAfter, unitCostMinor }) => [balanceAfter, unitCostMinor]))
      .toEqual(Array.from({ length: 20 }, (_, index) => [index + 1, index]));
    expect(movements.every(({ recordedAt }, index) => index === 0 || recordedAt > movements[index - 1]!.recordedAt)).toBe(true);
  });
});

propertyTest("posted, backdated and voided records, full and partial stock counts among them, leave the ledger as a naive replay of the saved records", async () => {
  for (let run = 0; run < sequences; run++) {
    const seed = 88_000 + run;
    const next = random(seed);
    const productIds = await Promise.all(Array.from({ length: productsPerSequence }, registerProduct));
    // The sequence starts 8 days ago and moves forward past the point where backdating needs a reason.
    const start = Date.now() - 8 * dayMs;
    await rolledBack(async (tx) => {
      const accepted: Accepted[] = [];
      let clock = 0;

      for (let order = 0; order < writesPerSequence; order++) {
        const label = `seed ${seed}, write ${order}`;
        // A savepoint per write, so a rejected one leaves the sequence intact.
        const attempt = <T>(write: (savepoint: InventoryTransaction) => Promise<T>) =>
          tx.transaction(write).catch((error: unknown) => {
            if (error instanceof LedgerError) return error;
            throw error;
          });

        const saved = accepted.filter(({ voided }) => !voided);
        if (saved.length && next(0, 4) === 0) {
          const alreadyVoid = accepted.find(({ voided }) => voided);
          const target = alreadyVoid && next(0, 3) === 0 ? alreadyVoid : saved[next(0, saved.length - 1)]!;
          const reason = next(0, 5) === 0 ? " " : "Property test void";
          const result = await attempt((savepoint) => voidRecord(savepoint, { recordId: target.id, reason, accountId: null }));
          const refusal = target.voided ? "RECORD_ALREADY_VOID" : !reason.trim() ? "REASON_REQUIRED" : undefined;
          if (refusal) {
            expect(result, label).toBeInstanceOf(LedgerError);
            expect((result as LedgerError).code, label).toBe(refusal);
          } else {
            if (result instanceof Error) throw new Error(`${label}: ${result.message}`);
            target.voided = true;
          }
          continue;
        }

        // A third of the records are stock counts: full ones count every drink, partial ones some of them.
        const counting = next(0, 2) === 0;
        // Mostly later than the last record, sometimes backdated, sometimes at an earlier record's exact time. An
        // Inköp at a count's time, saved after it, must still post before the count.
        clock = Math.max(0, clock + next(-30, 240));
        const choice = next(0, 9);
        const earlierCounts = accepted.filter(({ record }) => record.kind === "stock-count");
        const sameTimeAs = !counting && earlierCounts.length && next(0, 1) === 0 ? earlierCounts : accepted;
        const effectiveAt = new Date(choice === 2 && sameTimeAs.length
          ? sameTimeAs[next(0, sameTimeAs.length - 1)]!.record.effectiveAt.valueOf()
          : start + (choice < 2 ? next(0, clock) : clock) * minuteMs);
        const counted = next(0, 1) === 0 ? productIds : productIds.filter(() => next(0, 1) === 0);
        const kind = counting ? "stock-count" : (["stock-purchase", "stock-purchase", "waste", "representation"] as const)[next(0, 3)]!;
        const lines = counting
          ? (counted.length ? counted : [productIds[0]!]).map((productId) => ({
            productId, quantity: next(0, 3) === 0 ? 0 : next(1, 40), unitCostMinor: next(0, 2) === 0 ? null : next(300, 1500), note: null,
          }))
          : Array.from({ length: next(1, 3) }, () => {
            const quantity = next(1, 40);
            return {
              productId: productIds[next(0, productsPerSequence - 1)]!,
              quantity,
              unitCostMinor: kind !== "stock-purchase" ? null : next(0, 3) === 0 ? next(0, 5000) / quantity : next(500, 1500),
              note: null,
            };
          });
        const age = Date.now() - effectiveAt.valueOf();
        const nearLimit = Math.abs(age - backdatingReasonAfterMs) < 2 * minuteMs;
        const backdatingReason = nearLimit || next(0, 1) === 0 ? "Property test backdating" : null;
        const record: Accepted["record"] = {
          kind, effectiveAt, backdatingReason, note: null, accountId: null, lines, wasteReason: kind === "waste" ? "broken" : null,
        };

        const result = await attempt((savepoint) => post(savepoint, record));
        if (age > backdatingReasonAfterMs && !backdatingReason) {
          expect(result, label).toBeInstanceOf(LedgerError);
          expect((result as LedgerError).code, label).toBe("REASON_REQUIRED");
        } else {
          if (result instanceof Error) throw new Error(`${label}: ${result.message}`);
          accepted.push({ order, id: (result as PostedRecord).id, record, voided: false });
        }
      }

      const cached = await currentBalances(tx, productIds);
      for (const productId of productIds) {
        const expected = naiveReplay(accepted, productId);
        const actual = await productMovements(tx, productId);
        const label = `seed ${seed}, product ${productIds.indexOf(productId)}`;
        expect(actual.map(({ recordId, quantity, balanceAfter }) => [recordId, quantity, balanceAfter]), label)
          .toEqual(expected.map(({ recordId, quantity, balanceAfter }) => [recordId, quantity, balanceAfter]));
        actual.forEach((movement, index) => {
          const { counted } = expected[index]!;
          if (counted !== null) expect(movement.balanceAfter, `${label}, movement ${index} after a count`).toBe(counted);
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
