import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { emptyReports } from "../db/schema";
import { withInventoryTransaction } from "../inventory/transaction";
import { insertStockCount } from "../stock-counts/save";
import { pendingReport } from "./reports";

export class EmptyReportResolutionError extends Error {
  constructor(message: string, readonly status: 400 | 409) {
    super(message);
  }
}

export function resolveEmptyReport(
  db: PostgresJsDatabase,
  { id, decision, quantity, accountId }: {
    id: string;
    decision: "confirmed" | "denied";
    quantity: number;
    accountId: string;
  },
) {
  if (decision === "denied" && quantity <= 0) {
    throw new EmptyReportResolutionError("Ange hur många som finns kvar, minst en.", 400);
  }

  return withInventoryTransaction(db, async (tx) => {
    const [report] = await tx.select({ productId: emptyReports.productId }).from(emptyReports)
      .where(and(eq(emptyReports.id, id), pendingReport));
    if (!report) throw new EmptyReportResolutionError("Rapporten väntar inte längre på kontroll. Ladda om sidan.", 409);
    const resolvedQuantity = decision === "confirmed" ? 0 : quantity;
    const count = await insertStockCount(tx, [{ productId: report.productId, quantity: resolvedQuantity, note: null }], accountId);
    await tx.update(emptyReports).set({ countId: count.id, decision, resolvedQuantity }).where(eq(emptyReports.id, id));
    return { id: count.id };
  });
}
