import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { emptyReports } from "../db/schema";
import { withInventoryTransaction } from "../inventory/transaction";
import { saveStockCount } from "../stock-counts/save";
import { pendingReport } from "./reports";

export class EmptyReportResolutionError extends Error {
  constructor(message: string, readonly status: 400 | 409) {
    super(message);
  }
}

/** Resolves an Empty report with a Partial stock count of the drink: zero, or the quantity found. */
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
    const countId = await saveStockCount(tx, {
      effectiveAt: null, partial: true, note: null, backdatingReason: null,
      items: [{ productId: report.productId, quantity: resolvedQuantity, note: null, openingUnitCostMinor: null }],
    }, accountId, { resolvesReport: true });
    await tx.update(emptyReports).set({ countId, decision, resolvedQuantity }).where(eq(emptyReports.id, id));
    return { id: countId };
  });
}
