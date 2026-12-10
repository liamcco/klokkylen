import {
  canPant, defaultCanPantMinor, recordedReceiptAmount, stockPurchaseUnits, type StockPurchaseLine,
} from "@klokkylen/contracts/stock-purchases";

export type LineDraft = {
  key: string;
  original?: StockPurchaseLine & { id: string };
  productId: string;
  quantity: string;
  unitsPerPack: string;
  unitPrice: string;
  exactNet: string;
  pantPerCan: string;
  note: string;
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
    quantity: String(original?.quantity ?? 1),
    unitsPerPack: original?.unitsPerPack?.toString() ?? "",
    unitPrice: amountText(price),
    exactNet: original && original.netAmountMinor % units !== 0 ? amountText(original.netAmountMinor) : "",
    pantPerCan: recordedPantText(original),
    note: original?.note ?? "",
  };
}

export function minorAmount(text: string, allowNegative = false) {
  const value = text.trim().replace(",", ".");
  if (!value) return null;
  const negative = value.startsWith("-");
  const magnitude = negative && allowNegative ? value.slice(1) : value;
  if (!/^\d+(\.\d{1,2})?$/.test(magnitude)) return NaN;
  const [kronor, ore = ""] = magnitude.split(".");
  const minor = (negative ? -1 : 1) * (Number(kronor) * 100 + Number(ore.padEnd(2, "0")));
  return Number.isSafeInteger(minor) ? minor : NaN;
}

function recordedPantText(original?: StockPurchaseLine) {
  if (original?.pantMinor == null) return "";
  return amountText(original.pantMinor / stockPurchaseUnits(original));
}

export function receiptLine(draft: LineDraft, isCan: boolean, headerPant: number | null = null) {
  const quantity = Number(draft.quantity);
  const unitsPerPack = draft.unitsPerPack.trim() ? Number(draft.unitsPerPack) : null;
  const units = stockPurchaseUnits({ quantity, unitsPerPack });
  const unitPrice = minorAmount(draft.unitPrice) ?? NaN;
  const exactNet = minorAmount(draft.exactNet);
  const original = draft.original;
  const sameProduct = original?.productId === draft.productId;
  const sameUnits = original && sameProduct && units === stockPurchaseUnits(original);
  const samePrice = original && sameProduct && unitPrice === Math.round(original.netAmountMinor / stockPurchaseUnits(original));

  const keepRecordedPant = original && sameUnits && (
    !isCan || minorAmount(draft.pantPerCan) === minorAmount(recordedPantText(original))
  );
  const defaultPant = headerPant === null ? defaultCanPantMinor : 0;
  const submitted = {
    id: original?.id ?? null,
    productId: draft.productId,
    quantity,
    unitsPerPack,
    netAmountMinor: exactNet ?? units * unitPrice,
    purchasePriceMinor: exactNet !== null || samePrice ? undefined : unitPrice,
    keepRecordedPant: keepRecordedPant || undefined,
    pantPerCanMinor: isCan && !keepRecordedPant ? minorAmount(draft.pantPerCan) : null,
    note: draft.note || null,
  };

  const pantMinor = keepRecordedPant
    ? original.pantMinor
    : isCan ? canPant(submitted, submitted.pantPerCanMinor ?? defaultPant) : null;
  return { submitted, pantMinor };
}

export function receiptAmounts(lines: { draft: LineDraft; isCan: boolean }[], headerPant: number | null = null) {
  const amounts = lines.map(({ draft, isCan }) => receiptLine(draft, isCan, headerPant));
  const totalPant = amounts.reduce((sum, { pantMinor }) => sum + (pantMinor ?? 0), 0);
  const recorded = recordedReceiptAmount({
    lines: amounts.map(({ submitted, pantMinor }) => ({ netAmountMinor: submitted.netAmountMinor, pantMinor })),
  });
  return { amounts, totalPant, recorded };
}

export function applyStockPurchaseScan(lines: LineDraft[], productId: string, quantity: string, unitPrice: string, exactNet = "") {
  const existing = lines.find((line) => line.productId === productId);
  if (existing) {
    return lines.map((line) => line === existing ? { ...line, quantity, unitPrice, exactNet } : line);
  }
  if (lines.length >= 100) return null;
  const first = lines[0];
  const blank = lines.length === 1 && first?.quantity === "1" && !first.productId && !first.unitPrice;
  const line = { ...draftLine(), productId, quantity, unitPrice, exactNet };
  return blank ? [line] : [...lines, line];
}

export function findStockPurchaseScan<Product extends { barcodes: string[] }>(products: Product[], barcode: string) {
  const product = products.find(({ barcodes }) => barcodes.includes(barcode));
  return product ? { product } : { barcode };
}
