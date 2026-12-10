import { and, eq } from "drizzle-orm";
import { emptyReports } from "../db/schema";
import { RequestError } from "../http-input";
import type { InventoryTransaction } from "../inventory/transaction";
import { saveStockCount } from "../stock-counts/save";
import { pendingReport } from "./reports";

/** Resolves an Empty report with a Partial stock count of the drink: zero, or the quantity found. */
export async function resolveEmptyReport(
  tx: InventoryTransaction,
  { id, decision, quantity, accountId }: {
    id: string;
    decision: "confirmed" | "denied";
    quantity: number;
    accountId: string;
  },
) {
  if (decision === "denied" && quantity <= 0) {
    throw new RequestError("Ange hur många som finns kvar, minst en.");
  }

  const [report] = await tx.select({ productId: emptyReports.productId }).from(emptyReports)
    .where(and(eq(emptyReports.id, id), pendingReport));
  if (!report) throw new RequestError("Rapporten väntar inte längre på kontroll. Ladda om sidan.", 409);
  const countId = await saveStockCount(tx, {
    effectiveAt: null, partial: true, note: null, backdatingReason: null,
    items: [{ productId: report.productId, quantity, note: null, openingUnitCostMinor: null }],
  }, accountId, { resolvesReport: true });
  await tx.update(emptyReports).set({ countId, decision, resolvedQuantity: quantity }).where(eq(emptyReports.id, id));
  return { id: countId };
}
