import { afterAll, expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { backdatingReasonAfterMs } from "@klokkylen/contracts/ledger";
import { createApp } from "../app";
import { signedInAsAdmin } from "../auth/test-access";
import type { InventoryTransaction } from "../inventory/transaction";
import {
  balanceAt, bottleRemainingAt, currentBalances, LedgerError, post, productBottles, productMovements, voidRecord,
  type PostedRecord, type RecordToPost,
} from ".";

// Random records, including counts, write-offs and liquor bottle actions, are checked against a naive replay.

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
const db = client ? drizzle({ client }) : undefined;
const app = createApp(client, signedInAsAdmin);
const propertyTest = test.skipIf(!client);
afterAll(async () => client?.end());

const sequences = 12;
const writesPerSequence = 40;
const unitProducts = 3;
const liquorProducts = 2;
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

async function registerProduct(kind: "unit" | "liquor" = "unit", volumeMl = 700) {
  const response = await app.request("/api/products", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Ledger property " + crypto.randomUUID(), kind, barcodes: [],
      ...(kind === "unit" ? { container: "can", shelf: "beer" } : { volumeMl, alcoholByVolume: 40 }),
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

/** A saved or voided record, with the bottles each of its Inköp lines brought. */
type Accepted = { order: number; id: string; record: RecordToPost & { effectiveAt: Date }; voided: boolean; bottles: string[][] };
type Bottle = { volumeMl: number; costMinor: number };
type Expected = {
  recordId: string; quantity: number; unitCostMinor: number; balanceAfter: number; averageCostAfterMinor: number; at: number;
  bottleId: string | null; bottleRemainingAfterMl: number | null; counted: number | null;
};
type Step = {
  recordId: string; order: number; kind: RecordToPost["kind"]; at: number; precedence: number; sequence: [number, number];
  line: RecordToPost["lines"][number]; bottleId: string | null;
};

/**
 * The stock rule from scratch: the saved records' lines in order of effective time, arrivals first at the same
 * time, then saving order, then line. Unit arrivals average their cost into what is on hand and write-offs leave at
 * that average. A liquor bottle arrives full or at the fill found. A count sets its remaining ml, Töm sets it to
 * zero, and a write-off subtracts the amount used. The product balance sums the bottles and its average cost
 * values only the liquor physically on hand. Voided records are left out.
 */
function naiveReplay(accepted: Accepted[], productId: string, bottles: Map<string, Bottle>) {
  const steps = accepted
    .filter(({ voided }) => !voided)
    .flatMap(({ order, id, record, bottles: arrived }) => record.lines.flatMap((line, index): Step[] => {
      if (line.productId !== productId) return [];
      const step = { recordId: id, order, kind: record.kind, at: record.effectiveAt.valueOf(), precedence: record.kind === "stock-purchase" ? 0 : 1 };
      if ("bottles" in line) return arrived[index]!.map((bottleId, sequence) => ({ ...step, sequence: [index, sequence], line, bottleId }));
      return [{ ...step, sequence: [index, 0], line, bottleId: line.bottleId ?? null }];
    }))
    .filter(({ kind }) => kind !== "bottle-opening")
    .sort((a, b) => a.at - b.at || a.precedence - b.precedence || a.order - b.order ||
      a.sequence[0] - b.sequence[0] || a.sequence[1] - b.sequence[1]);

  let balance = 0;
  let average = 0;
  let averageKnown = false;
  const remaining = new Map<string, number>();
  const movements = steps.map(({ recordId, kind, at, line, bottleId }): Expected => {
    if (bottleId === null) {
      if (!("quantity" in line)) throw new Error("A unit line states a quantity.");
      // Waste and Representation take the stated quantity out at the average cost on hand.
      const counted = kind === "stock-count" ? line.quantity : null;
      const outgoing = kind === "waste" || kind === "representation";
      const quantity = counted !== null ? counted - balance : outgoing ? -line.quantity : line.quantity;
      const unitCostMinor = outgoing ? average : counted === null ? line.unitCostMinor ?? 0
        : quantity <= 0 || averageKnown ? average : line.unitCostMinor ?? 0;
      if (quantity > 0) {
        average = balance <= 0 ? unitCostMinor : (balance * average + quantity * unitCostMinor) / (balance + quantity);
        averageKnown = counted === null || averageKnown || line.unitCostMinor !== null;
      }
      balance += quantity;
      return { recordId, quantity, unitCostMinor, balanceAfter: balance, averageCostAfterMinor: average, at, bottleId, bottleRemainingAfterMl: null, counted };
    }
    const bottle = bottles.get(bottleId)!;
    const before = remaining.get(bottleId) ?? 0;
    const counted = kind === "stock-count" ? ("bottles" in line ? line.bottles.countedMl! : line.quantity) : null;
    let quantity = bottle.volumeMl;
    if (counted !== null) quantity = counted - before;
    else if (kind === "bottle-emptying") quantity = 0 - before;
    else if ("quantity" in line && (kind === "waste" || kind === "representation")) quantity = -line.quantity;
    remaining.set(bottleId, before + quantity);
    balance = 0;
    const onHand = [...remaining].filter(([, ml]) => ml > 0).sort(([a], [b]) => a < b ? -1 : 1);
    for (const ml of remaining.values()) balance += ml;
    const onHandMl = onHand.reduce((total, [, ml]) => total + ml, 0);
    const value = onHand.reduce((total, [id, ml]) => total + ml * bottles.get(id)!.costMinor / bottles.get(id)!.volumeMl, 0);
    average = onHandMl > 0 ? value / onHandMl : 0;
    return {
      recordId, quantity, unitCostMinor: bottle.costMinor / bottle.volumeMl, balanceAfter: balance, averageCostAfterMinor: average,
      at, bottleId, bottleRemainingAfterMl: before + quantity, counted,
    };
  });
  return { movements, remaining };
}

/** A bottle opens on its earliest Öppna, outflow or discovery with some liquor already gone. */
function naiveOpenedAt(accepted: Accepted[], movements: Expected[], bottleId: string) {
  const explicit = accepted.filter(({ voided, record }) => !voided && record.kind === "bottle-opening" &&
    record.lines.some((line) => "bottleId" in line && line.bottleId === bottleId));
  const foundOpen = accepted.filter(({ voided, record, bottles }) => !voided && record.kind === "stock-count" &&
    record.lines.some((line, index) => bottles[index]?.includes(bottleId) &&
      "bottles" in line && line.bottles.countedMl! < line.bottles.volumeMl));
  const outflows = movements.filter((movement) => movement.bottleId === bottleId && movement.quantity < 0);
  const dates = [...explicit, ...foundOpen].map(({ record }) => record.effectiveAt.valueOf()).concat(outflows.map(({ at }) => at));
  return dates.length ? Math.min(...dates) : null;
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
    const units = await Promise.all(Array.from({ length: unitProducts }, () => registerProduct()));
    const volumes = new Map<string, number>();
    const liquor = await Promise.all(Array.from({ length: liquorProducts }, async () => {
      const volumeMl = [500, 700, 1000][next(0, 2)]!;
      const productId = await registerProduct("liquor", volumeMl);
      volumes.set(productId, volumeMl);
      return productId;
    }));
    const productIds = [...units, ...liquor];
    // The sequence starts 8 days ago and moves forward past the point where backdating needs a reason.
    const start = Date.now() - 8 * dayMs;
    await rolledBack(async (tx) => {
      const accepted: Accepted[] = [];
      const bottles = new Map<string, Bottle & { productId: string }>();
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
        // Töm and Öppna act on any bottle ever created, including emptied ones and those of a voided Inköp.
        const known = [...bottles.keys()];
        const action = next(0, known.length ? 5 : 3);
        let record: Omit<RecordToPost, "effectiveAt" | "backdatingReason">;
        if (counting) {
          const counted = next(0, 1) === 0 ? units : units.filter(() => next(0, 1) === 0);
          const lines: RecordToPost["lines"] = (counted.length ? counted : [units[0]!]).map((productId) => ({
            productId, quantity: next(0, 3) === 0 ? 0 : next(1, 40), unitCostMinor: next(0, 2) === 0 ? null : next(300, 1500), note: null,
          }));
          for (const bottleId of known.filter(() => next(0, 3) === 0)) {
            const { productId, volumeMl } = bottles.get(bottleId)!;
            lines.push({ productId, bottleId, quantity: Math.round(volumeMl * next(0, 10) / 10), unitCostMinor: null, note: null });
          }
          if (next(0, 3) === 0) {
            const productId = liquor[next(0, liquor.length - 1)]!;
            const volumeMl = volumes.get(productId)!;
            lines.push({
              productId, note: null,
              bottles: { count: 1, volumeMl, costMinor: next(10_000, 40_000), countedMl: Math.round(volumeMl * next(1, 10) / 10) },
            });
          }
          record = { kind: "stock-count", note: null, accountId: null, lines };
        } else if (action >= 4) {
          const bottleId = known[next(0, known.length - 1)]!;
          const line = { productId: bottles.get(bottleId)!.productId, quantity: 0, unitCostMinor: 0, bottleId, note: null };
          record = { kind: action === 4 ? "bottle-emptying" : "bottle-opening", note: null, accountId: null, lines: [line] };
        } else {
          const kind = (["stock-purchase", "stock-purchase", "waste", "representation"] as const)[action]!;
          const choices = kind === "stock-purchase" ? productIds : [...units, ...known];
          const lines = Array.from({ length: next(1, 3) }, () => {
            const id = choices[next(0, choices.length - 1)]!;
            const bottle = bottles.get(id);
            if (bottle) return { productId: bottle.productId, bottleId: id, quantity: next(1, 20) * 10, unitCostMinor: null, note: null };
            const productId = id;
            if (liquor.includes(productId)) {
              const costMinor = next(0, 3) === 0 ? next(0, 50_000) / 3 : next(10_000, 40_000);
              return { productId, note: null, bottles: { count: next(1, 3), volumeMl: volumes.get(productId)!, costMinor } };
            }
            const quantity = next(1, 40);
            const unitCostMinor = kind !== "stock-purchase" ? null : next(0, 3) === 0 ? next(0, 5000) / quantity : next(500, 1500);
            return { productId, quantity, unitCostMinor, note: null };
          });
          record = { kind, note: null, accountId: null, lines, wasteReason: kind === "waste" ? "broken" : null };
        }
        const age = Date.now() - effectiveAt.valueOf();
        const nearLimit = Math.abs(age - backdatingReasonAfterMs) < 2 * minuteMs;
        const backdatingReason = nearLimit || next(0, 1) === 0 ? "Property test backdating" : null;
        const full: RecordToPost & { effectiveAt: Date } = { ...record, effectiveAt, backdatingReason };

        const result = await attempt((savepoint) => post(savepoint, full));
        if (age > backdatingReasonAfterMs && !backdatingReason) {
          expect(result, label).toBeInstanceOf(LedgerError);
          expect((result as LedgerError).code, label).toBe("REASON_REQUIRED");
          continue;
        }
        if (result instanceof Error) throw new Error(`${label}: ${result.message}`);
        const { id, lineIds } = result as PostedRecord;
        const arrived: string[][] = [];
        for (const [index, line] of full.lines.entries()) {
          if (!("bottles" in line)) {
            arrived.push([]);
            continue;
          }
          const lineBottles = (await productBottles(tx, line.productId)).filter(({ recordLineId }) => recordLineId === lineIds[index]);
          expect(lineBottles.map(({ volumeMl, costMinor }) => ({ volumeMl, costMinor })), label)
            .toEqual(Array(line.bottles.count).fill({ volumeMl: line.bottles.volumeMl, costMinor: line.bottles.costMinor }));
          for (const { id: bottleId } of lineBottles) bottles.set(bottleId, { ...line.bottles, productId: line.productId });
          arrived.push(lineBottles.map(({ id: bottleId }) => bottleId));
        }
        accepted.push({ order, id, record: full, voided: false, bottles: arrived });
      }

      const cached = await currentBalances(tx, productIds);
      for (const productId of productIds) {
        const { movements: expected, remaining } = naiveReplay(accepted, productId, bottles);
        const actual = await productMovements(tx, productId);
        const label = `seed ${seed}, product ${productIds.indexOf(productId)}`;
        expect(actual.map(({ recordId, quantity, balanceAfter, bottleId, bottleRemainingAfterMl }) =>
          [recordId, quantity, balanceAfter, bottleId, bottleRemainingAfterMl]), label)
          .toEqual(expected.map(({ recordId, quantity, balanceAfter, bottleId, bottleRemainingAfterMl }) =>
            [recordId, quantity, balanceAfter, bottleId, bottleRemainingAfterMl]));
        actual.forEach((movement, index) => {
          const { counted } = expected[index]!;
          if (counted !== null) {
            const afterCount = movement.bottleRemainingAfterMl ?? movement.balanceAfter;
            expect(afterCount, `${label}, movement ${index} after a count`).toBe(counted);
          }
          expectClose(movement.unitCostMinor, expected[index]!.unitCostMinor, `${label}, movement ${index} cost`);
          expectClose(movement.averageCostAfterMinor, expected[index]!.averageCostAfterMinor, `${label}, movement ${index} average`);
        });

        const last = expected.at(-1) ?? { balanceAfter: 0, averageCostAfterMinor: 0 };
        expect(cached.get(productId)!.balance, label).toBe(last.balanceAfter);
        expectClose(cached.get(productId)!.averageCostMinor, last.averageCostAfterMinor, `${label}, cached average`);

        for (const bottle of await productBottles(tx, productId)) {
          expect(bottle.remainingMl, `${label}, bottle ${bottle.id} remaining`).toBe(remaining.get(bottle.id) ?? 0);
          expect(bottle.openedAt?.valueOf() ?? null, `${label}, bottle ${bottle.id} opened`).toBe(naiveOpenedAt(accepted, expected, bottle.id));
        }

        for (let probe = 0; probe < 3; probe++) {
          const at = start + next(-1, clock + 1) * minuteMs + next(0, 1) * 30_000;
          const through = expected.filter((movement) => movement.at <= at);
          expect((await balanceAt(tx, productId, new Date(at))).balance, `${label}, balance at ${at}`).toBe(through.at(-1)?.balanceAfter ?? 0);
          const bottleId = [...remaining.keys()][next(0, remaining.size)];
          if (bottleId) {
            expect(await bottleRemainingAt(tx, bottleId, new Date(at)), `${label}, bottle at ${at}`)
              .toBe(through.filter((movement) => movement.bottleId === bottleId).at(-1)?.bottleRemainingAfterMl ?? 0);
          }
        }
      }
      expect(bottles.size, `seed ${seed} brings liquor`).toBeGreaterThan(0);
    });
  }
}, 120_000);
