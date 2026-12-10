import { createHash } from "node:crypto";
import { eq, lte, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { inventoryOperations } from "../db/schema";
import { RequestError, recordId } from "../http-input";
import { withInventoryTransaction, type InventoryTransaction } from "./transaction";

export class InventoryOperationConflict extends RequestError {
  readonly code = "OPERATION_KEY_CONFLICT";

  constructor() {
    super("This operation key was already used for another request.", 409);
  }
}

export function inventoryOperation(key: string | undefined, accountId: string | null, scope: string, payload: unknown) {
  if (key === undefined) return undefined;
  try {
    key = recordId(key);
  } catch {
    throw new RequestError("Send a valid inventory operation key.");
  }
  const fingerprint = createHash("sha256").update(JSON.stringify([scope, payload])).digest("hex");
  return { key, accountId, fingerprint };
}

export type InventoryOperation = ReturnType<typeof inventoryOperation>;

export function withInventoryOperation<T extends { id: string }>(
  db: PostgresJsDatabase, operation: InventoryOperation, command: (tx: InventoryTransaction) => Promise<T>,
) {
  return withInventoryTransaction(db, async (tx) => {
    if (!operation) return command(tx);
    await tx.delete(inventoryOperations).where(lte(inventoryOperations.expiresAt, sql`statement_timestamp()`));
    const [previous] = await tx.select().from(inventoryOperations).where(eq(inventoryOperations.key, operation.key));
    if (previous) {
      if (previous.accountId !== operation.accountId || previous.fingerprint !== operation.fingerprint) {
        throw new InventoryOperationConflict();
      }
      // Each operation scope stores one wire response shape.
      return previous.result as T;
    }
    const result = await command(tx);
    await tx.insert(inventoryOperations).values({ ...operation, result });
    return result;
  });
}
