import { stockPurchaseUnits } from "@klokkylen/contracts/stock-purchases";
import { maxStockQuantity } from "@klokkylen/contracts/stock-counts";
import { RequestError, readEventTime, readObject, readText, recordId } from "../http-input";
import type { StockPurchaseDraft } from "./save";

function wholeNumber(value: unknown, label: string, minimum: number, maximum = maxStockQuantity) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum || value > maximum) {
    throw new RequestError(`Enter a valid ${label}.`);
  }
  return value;
}

function note(value: unknown, label: string) {
  return value == null || (typeof value === "string" && !value.trim()) ? null : readText(value, label, 1000);
}

export function readStockPurchase(body: Record<string, unknown>): StockPurchaseDraft {
  const arrivedAt = readEventTime(body.arrivedAt, "arrival time");
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 100) {
    throw new RequestError("Enter between 1 and 100 receipt lines.");
  }
  const lines = body.lines.map((entry: unknown) => {
    const line = readObject(entry);
    if (typeof line.productId !== "string") throw new RequestError("Choose a product for each line.");
    const quantity = wholeNumber(line.quantity, "quantity", 1);
    const unitsPerPack = line.unitsPerPack == null ? null : wholeNumber(line.unitsPerPack, "pack size", 1);
    const units = stockPurchaseUnits({ quantity, unitsPerPack });
    if (units > maxStockQuantity) {
      throw new RequestError("The number of units on a line is too large.");
    }
    if (line.id != null && typeof line.id !== "string") throw new RequestError("Invalid receipt line ID.");
    const netAmountMinor = wholeNumber(line.netAmountMinor, "net amount", 0);
    const purchasePriceMinor = line.purchasePriceMinor === undefined ? undefined
      : wholeNumber(line.purchasePriceMinor, "inköpspris per enhet", 0);
    if (purchasePriceMinor !== undefined && purchasePriceMinor * units !== netAmountMinor) {
      throw new RequestError("Radbeloppet måste stämma med antal enheter och inköpspris.");
    }
    if (line.keepRecordedPant !== undefined && typeof line.keepRecordedPant !== "boolean") {
      throw new RequestError("Choose whether to keep the recorded pant.");
    }
    return {
      keepRecordedPant: line.keepRecordedPant === true,
      id: typeof line.id === "string" ? recordId(line.id) : line.id === null ? null : undefined,
      productId: recordId(line.productId),
      quantity,
      unitsPerPack,
      netAmountMinor,
      purchasePriceMinor,
      pantPerCanMinor: line.pantPerCanMinor == null ? null : wholeNumber(line.pantPerCanMinor, "pant per can", 0),
      note: note(line.note, "Line note"),
    };
  });
  return {
    arrivedAt,
    lines,
    receiptTotalMinor: body.receiptTotalMinor == null ? null
      : wholeNumber(body.receiptTotalMinor, "receipt total", -maxStockQuantity - 1),
    pantMinor: body.pantMinor === undefined ? undefined : body.pantMinor === null ? null
      : wholeNumber(body.pantMinor, "receipt pant", 0),
    returnedPantMinor: body.returnedPantMinor === undefined ? undefined
      : wholeNumber(body.returnedPantMinor, "returned pant", 0),
    receiptNote: note(body.receiptNote, "Receipt note"),
  };
}
