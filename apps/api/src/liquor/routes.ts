import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import {
  liquorPaths, type BottleActionKind, type BottleActionResult, type LiquorErrorBody, type LiquorErrorCode,
} from "@klokkylen/contracts/liquor";
import { parseBottleActionBody, type BottleActionInput } from "@klokkylen/contracts/liquor-wire";
import type { ViewerEnv } from "../auth/viewer";
import { RequestError, readBody, recordId } from "../http-input";
import { InventoryOperationConflict, inventoryOperation, withInventoryOperation } from "../inventory/operations";
import type { InventoryTransaction } from "../inventory/transaction";
import { bottleRemainingAt, LedgerError, post } from "../ledger";
import { ledgerErrorStatus } from "../records/routes";
import { bottleProduct, isLiquorProduct, listLiquor, liquorBottle, productLiquorBottles } from "./queries";

/** A bottle that can't take the action, such as Töm on a bottle that is already empty. */
class BottleConflict extends Error {
  constructor(readonly code: "BOTTLE_ALREADY_OPENED" | "BOTTLE_EMPTY", message: string) {
    super(message);
  }
}

function failure(code: LiquorErrorCode, error: string): LiquorErrorBody {
  return { code, error };
}

async function databaseNow(tx: InventoryTransaction) {
  const [clock] = await tx.execute<{ ms: number }>(sql`select extract(epoch from clock_timestamp()) * 1000 as ms`);
  return new Date(Number(clock!.ms));
}

/**
 * Saves Öppna or Töm for a bottle that has liquor left at the effective time. Öppna marks the bottle opened and
 * posts nothing; Töm posts the bottle down to 0 ml. Both are records that can be voided.
 */
async function saveBottleAction(tx: InventoryTransaction, kind: BottleActionKind, bottleId: string, input: BottleActionInput,
  accountId: string | null): Promise<BottleActionResult> {
  const bottle = await liquorBottle(tx, bottleId);
  const productId = await bottleProduct(tx, bottleId);
  if (!bottle || !productId) throw new RequestError("Bottle not found.", 404);
  const effectiveAt = input.effectiveAt ?? await databaseNow(tx);
  if (await bottleRemainingAt(tx, bottleId, effectiveAt) <= 0) {
    throw new BottleConflict("BOTTLE_EMPTY", "The bottle is empty at that time.");
  }
  if (kind === "bottle-opening" && bottle.openedAt && new Date(bottle.openedAt) <= effectiveAt) throw new BottleConflict("BOTTLE_ALREADY_OPENED", "The bottle is already opened.");

  const { id } = await post(tx, {
    kind, effectiveAt, backdatingReason: input.backdatingReason, note: null, accountId,
    lines: [{ productId, quantity: 0, unitCostMinor: 0, bottleId, note: null }],
  });
  return { id, kind, bottle: (await liquorBottle(tx, bottleId))! };
}

export function liquorRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  if (!db) return routes.all("*", (c) => c.json(failure("LIQUOR_UNAVAILABLE", "Liquor database is unavailable."), 503));
  routes.onError((error, c) => {
    if (error instanceof InventoryOperationConflict) return c.json(failure(error.code, error.message), 409);
    if (error instanceof RequestError) {
      return c.json(failure(error.status === 404 ? "NOT_FOUND" : "INVALID_INPUT", error.message), error.status);
    }
    if (error instanceof BottleConflict) return c.json(failure(error.code, error.message), 409);
    if (error instanceof LedgerError) return c.json(failure(error.code, error.message), ledgerErrorStatus[error.code]);
    return c.json(failure("LIQUOR_REQUEST_FAILED", "Could not complete the liquor request."), 500);
  });

  routes.get("/", async (c) => c.json(await listLiquor(db)));

  routes.get(liquorPaths.detail, async (c) => {
    const productId = recordId(c.req.param("productId"));
    const detail = await db.transaction(async (tx) => {
      if (!await isLiquorProduct(tx, productId)) throw new RequestError("Liquor product not found.", 404);
      return { bottles: await productLiquorBottles(tx, productId) };
    }, { isolationLevel: "repeatable read", accessMode: "read only" });
    return c.json(detail);
  });

  for (const [path, kind] of [[liquorPaths.opening, "bottle-opening"], [liquorPaths.emptying, "bottle-emptying"]] as const) {
    routes.post(path, async (c) => {
      const bottleId = recordId(c.req.param("id"));
      const parsed = parseBottleActionBody(await readBody(c));
      if ("error" in parsed) throw new RequestError(parsed.error);
      const { accountId } = c.get("viewer");
      const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, kind, { bottleId, ...parsed.value });
      const result = await withInventoryOperation(db, operation, (tx) => saveBottleAction(tx, kind, bottleId, parsed.value, accountId));
      return c.json(result, 201);
    });
  }

  return routes;
}
