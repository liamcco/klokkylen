import {
  canPant, defaultCanPantMinor, recordedReceiptAmount, stockPurchaseUnits, type StockPurchaseLine,
} from "@klokkylen/contracts/stock-purchases";

export type LineDraft = {
  key: string;
  original?: StockPurchaseLine & { id: string };
  productId: string;
  quantity: string;
  unitPrice: string;
  pantPerCan: string;
};

export function amountText(minor: number | null | undefined) {
  return minor == null ? "" : (minor / 100).toFixed(2).replace(".", ",");
}

export function draftLine(original?: StockPurchaseLine & { id: string }): LineDraft {
  const units = original ? stockPurchaseUnits(original) : 1;
  const price = original && Math.round(original.netAmountMinor / units);
  return {
    key: crypto.randomUUID(),
    original,
    productId: original?.productId ?? "",
    quantity: String(units),
    unitPrice: amountText(price),
    pantPerCan: recordedPantText(original),
  };
}

export function minorAmount(text: string) {
  const value = text.trim().replace(",", ".");
  if (!value) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return NaN;
  const [kronor, ore = ""] = value.split(".");
  const minor = Number(kronor) * 100 + Number(ore.padEnd(2, "0"));
  return Number.isSafeInteger(minor) ? minor : NaN;
}

function recordedPantText(original?: StockPurchaseLine) {
  if (original?.pantMinor == null) return "";
  const rate = original.pantMinor / stockPurchaseUnits(original);
  return rate === defaultCanPantMinor ? "" : amountText(rate);
}

export function receiptLine(draft: LineDraft, isCan: boolean) {
  const quantity = Number(draft.quantity);
  const unitPrice = minorAmount(draft.unitPrice) ?? NaN;
  const original = draft.original;
  const originalUnits = original && stockPurchaseUnits(original);
  const sameProduct = original?.productId === draft.productId;
  const sameQuantity = sameProduct && quantity === originalUnits;
  const samePrice = original && sameProduct && unitPrice === Math.round(original.netAmountMinor / stockPurchaseUnits(original));

  const keepRecordedPant = original && sameQuantity && (
    !isCan || minorAmount(draft.pantPerCan) === minorAmount(recordedPantText(original))
  );
  const submitted = {
    id: original?.id ?? null,
    productId: draft.productId,
    // Keep pack breakdown and exact net amounts from saved receipts when their values stay the same.
    quantity: original && sameQuantity ? original.quantity : quantity,
    unitsPerPack: sameQuantity ? original?.unitsPerPack ?? null : null,
    netAmountMinor: samePrice && sameQuantity ? original.netAmountMinor : quantity * unitPrice,
    purchasePriceMinor: samePrice ? undefined : unitPrice,
    keepRecordedPant: keepRecordedPant || undefined,
    pantPerCanMinor: isCan && !keepRecordedPant ? minorAmount(draft.pantPerCan) : null,
    note: sameProduct ? original.note : null,
  };

  const pantMinor = keepRecordedPant
    ? original.pantMinor
    : isCan ? canPant(submitted, submitted.pantPerCanMinor ?? defaultCanPantMinor) : null;
  return { submitted, pantMinor };
}

export function receiptAmounts(lines: { draft: LineDraft; isCan: boolean }[]) {
  const amounts = lines.map(({ draft, isCan }) => receiptLine(draft, isCan));
  const totalPant = amounts.reduce((sum, { pantMinor }) => sum + (pantMinor ?? 0), 0);
  const recorded = recordedReceiptAmount({
    lines: amounts.map(({ submitted, pantMinor }) => ({ netAmountMinor: submitted.netAmountMinor, pantMinor })),
  });
  return { amounts, totalPant, recorded };
}

export function applyStockPurchaseScan(lines: LineDraft[], productId: string, quantity: string, unitPrice: string) {
  const existing = lines.find((line) => line.productId === productId);
  if (existing) {
    return lines.map((line) => line === existing ? { ...line, quantity, unitPrice } : line);
  }
  if (lines.length >= 100) return null;
  const first = lines[0];
  const blank = lines.length === 1 && first?.quantity === "1" && !first.productId && !first.unitPrice;
  const line = { ...draftLine(), productId, quantity, unitPrice };
  return blank ? [line] : [...lines, line];
}

export function findStockPurchaseScan<Product extends { barcodes: string[] }>(products: Product[], barcode: string) {
  const product = products.find(({ barcodes }) => barcodes.includes(barcode));
  return product ? { product } : { barcode };
}
