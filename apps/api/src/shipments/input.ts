import { shipmentUnits } from "../../../../shared/shipments";
import { maxStockQuantity } from "../../../../shared/stock-counts";
import { RequestError, readEventTime, readObject, readText, recordId } from "../http-input";

function wholeNumber(value: unknown, label: string, minimum: number, maximum = maxStockQuantity) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum || value > maximum) {
    throw new RequestError(`Enter a valid ${label}.`);
  }
  return value;
}

function pant(value: unknown) {
  return value == null ? null : wholeNumber(value, "pant amount", 0);
}

function note(value: unknown, label: string) {
  return value == null || (typeof value === "string" && !value.trim()) ? null : readText(value, label, 1000);
}

export function readShipment(body: Record<string, unknown>) {
  const arrivedAt = readEventTime(body.arrivedAt, "arrival time");
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 100) {
    throw new RequestError("Enter between 1 and 100 receipt lines.");
  }
  const lines = body.lines.map((entry: unknown) => {
    const line = readObject(entry);
    if (typeof line.productId !== "string") throw new RequestError("Choose a product for each line.");
    const quantity = wholeNumber(line.quantity, "quantity", 1);
    const unitsPerPack = line.unitsPerPack == null ? null : wholeNumber(line.unitsPerPack, "pack size", 1);
    if (shipmentUnits({ quantity, unitsPerPack }) > maxStockQuantity) {
      throw new RequestError("The number of units on a line is too large.");
    }
    if (line.id != null && typeof line.id !== "string") throw new RequestError("Invalid receipt line ID.");
    return {
      id: typeof line.id === "string" ? recordId(line.id) : line.id === null ? null : undefined,
      productId: recordId(line.productId),
      quantity,
      unitsPerPack,
      netAmountMinor: wholeNumber(line.netAmountMinor, "net amount", 0),
      pantMinor: pant(line.pantMinor),
      note: note(line.note, "Line note"),
    };
  });
  const pantMinor = pant(body.pantMinor);
  if (pantMinor !== null && lines.some((line) => line.pantMinor !== null)) {
    throw new RequestError("Record pant charged at either line or shipment level.");
  }
  return {
    arrivedAt,
    lines,
    pantMinor,
    returnedPantMinor: pant(body.returnedPantMinor) ?? 0,
    receiptTotalMinor: body.receiptTotalMinor == null ? null
      : wholeNumber(body.receiptTotalMinor, "receipt total", -maxStockQuantity - 1),
    receiptNote: note(body.receiptNote, "Receipt note"),
  };
}
