import { inArray } from "drizzle-orm";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import type { StockPurchaseInput } from "@klokkylen/contracts/stock-purchase-wire";
import { canPant, defaultCanPantMinor, isStockPurchaseProduct, stockPurchaseUnits } from "@klokkylen/contracts/stock-purchases";
import { updatePurchasePriceDefaults } from "../catalogue/purchase-price-default";
import { products, purchaseReceiptLines, purchaseReceipts } from "../db/schema";
import { RequestError } from "../http-input";
import type { InventoryTransaction } from "../inventory/transaction";
import { post } from "../ledger";
import { supersedePendingReports } from "../reports/reports";
import { resolveSupplier } from "../suppliers/suppliers";

/** Saves an Inköp: posts its arrivals to the stock ledger and keeps the receipt details. Returns the record ID. */
export async function saveStockPurchase(tx: InventoryTransaction, input: StockPurchaseInput, accountId: string | null) {
  const productIds = [...new Set(input.lines.map(({ productId }) => productId))];
  const registered = await tx.select({ id: products.id, kind: products.kind, container: products.container })
    .from(products).where(inArray(products.id, productIds));
  if (registered.length !== productIds.length) throw new RequestError("Choose a registered drink for each line.");
  if (!registered.every(isStockPurchaseProduct)) throw new RequestError("An Inköp can only record drinks sold by the can or bottle.");
  const cans = new Set(registered.filter(({ container }) => container === "can").map(({ id }) => id));

  const lines = input.lines.map((line) => {
    if (!cans.has(line.productId) && line.pantPerCanMinor !== null) throw new RequestError("Pant applies only to cans.");
    const pantMinor = cans.has(line.productId)
      ? canPant(line, line.pantPerCanMinor ?? (input.pantMinor === null ? defaultCanPantMinor : 0))
      : null;
    if (pantMinor !== null && pantMinor > maxStockQuantity) throw new RequestError("The pant amount on a line is too large.");
    return { ...line, units: stockPurchaseUnits(line), pantMinor };
  });

  const posted = await post(tx, {
    kind: "stock-purchase",
    effectiveAt: input.effectiveAt,
    backdatingReason: input.backdatingReason,
    note: input.note,
    accountId,
    supplierId: await resolveSupplier(tx, input.supplier),
    lines: lines.map(({ productId, units, netAmountMinor, note }) => ({
      productId, quantity: units, unitCostMinor: netAmountMinor / units, note,
    })),
  });
  const { receiptTotalMinor, pantMinor, returnedPantMinor } = input;
  await tx.insert(purchaseReceipts).values({ recordId: posted.id, receiptTotalMinor, pantMinor, returnedPantMinor });
  await tx.insert(purchaseReceiptLines).values(lines.map(({ quantity, unitsPerPack, netAmountMinor, pantMinor }, index) => ({
    recordLineId: posted.lineIds[index]!, packs: quantity, unitsPerPack, netAmountMinor, pantMinor,
  })));

  await supersedePendingReports(tx, productIds, { stockPurchaseId: posted.id });
  const prices = new Map<string, number>();
  for (const { productId, purchasePriceMinor } of lines) {
    if (purchasePriceMinor !== null && purchasePriceMinor > 0) prices.set(productId, purchasePriceMinor);
  }
  await updatePurchasePriceDefaults(tx, prices, accountId);
  return posted.id;
}
