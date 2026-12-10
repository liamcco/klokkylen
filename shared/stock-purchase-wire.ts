import { isJsonObject, isRecordId, parseEventTime, parseText } from "./http-values";
import { maxReasonLength, type StockMovement } from "./ledger";
import { parseReason } from "./ledger-wire";
import { maxStockQuantity } from "./stock-counts";
import { isSupplier, maxSupplierNameLength, type SupplierChoice } from "./suppliers";
import { stockPurchaseUnits, type StockPurchase, type StockPurchaseSummary } from "./stock-purchases";
import {
  arrayOf, hasFields, isFiniteNumber, isInteger, isString, isTimestamp, nullable, oneOf, type Check, type FieldChecks,
} from "./wire-checks";

type Parsed<T> = { value: T } | { error: string; status?: 404 };

export type StockPurchaseLineInput = {
  productId: string;
  quantity: number;
  unitsPerPack: number | null;
  netAmountMinor: number;
  purchasePriceMinor: number | null;
  pantPerCanMinor: number | null;
  note: string | null;
};

export type StockPurchaseInput = {
  effectiveAt: Date;
  supplier: SupplierChoice | null;
  lines: StockPurchaseLineInput[];
  receiptTotalMinor: number | null;
  pantMinor: number | null;
  returnedPantMinor: number;
  note: string | null;
  backdatingReason: string | null;
};

function isAmount(value: unknown, minimum = 0): value is number {
  return isInteger(value) && value >= minimum && value <= maxStockQuantity;
}

function optional<T>(value: unknown, check: (value: unknown) => value is T): T | null | undefined {
  if (value == null) return null;
  return check(value) ? value : undefined;
}

function parseNote(value: unknown): string | null | undefined {
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  return parseText(value, 1000) ?? undefined;
}

function parseLine(line: unknown): Parsed<StockPurchaseLineInput> {
  if (!isJsonObject(line)) return { error: "Send a JSON object." };
  if (typeof line.productId !== "string") return { error: "Choose a drink for each line." };
  if (!isRecordId(line.productId)) return { error: "Record not found.", status: 404 };
  const { quantity, netAmountMinor } = line;
  if (!isAmount(quantity, 1)) return { error: "Enter a valid quantity." };
  const unitsPerPack = optional(line.unitsPerPack, (value) => isAmount(value, 1));
  if (unitsPerPack === undefined) return { error: "Enter a valid pack size." };
  const units = stockPurchaseUnits({ quantity, unitsPerPack });
  if (units > maxStockQuantity) return { error: "The number of units on a line is too large." };
  if (!isAmount(netAmountMinor)) return { error: "Enter a valid net amount." };
  const purchasePriceMinor = optional(line.purchasePriceMinor, (value) => isAmount(value));
  if (purchasePriceMinor === undefined) return { error: "Enter a valid inköpspris per enhet." };
  if (purchasePriceMinor !== null && purchasePriceMinor * units !== netAmountMinor) {
    return { error: "Radbeloppet måste stämma med antal enheter och inköpspris." };
  }
  const pantPerCanMinor = optional(line.pantPerCanMinor, (value) => isAmount(value));
  if (pantPerCanMinor === undefined) return { error: "Enter a valid pant per can." };
  const note = parseNote(line.note);
  if (note === undefined) return { error: "Line note must contain 1 to 1000 characters." };
  return {
    value: {
      productId: line.productId.toLowerCase(), quantity, unitsPerPack, netAmountMinor, purchasePriceMinor, pantPerCanMinor, note,
    },
  };
}

function parseSupplier(value: unknown): Parsed<SupplierChoice | null> {
  if (value == null) return { value: null };
  if (!isJsonObject(value)) return { error: "Choose a supplier." };
  if ("id" in value) {
    if (typeof value.id !== "string" || "name" in value) return { error: "Choose a supplier." };
    return isRecordId(value.id) ? { value: { id: value.id.toLowerCase() } } : { error: "Supplier not found.", status: 404 };
  }
  const name = parseText(value.name, maxSupplierNameLength);
  return name ? { value: { name } } : { error: `Supplier name must contain 1 to ${maxSupplierNameLength} characters.` };
}

/** Reads a stock purchase request body. */
export function parseStockPurchaseBody(body: Record<string, unknown>): Parsed<StockPurchaseInput> {
  const effectiveAt = parseEventTime(body.effectiveAt);
  if (!effectiveAt) return { error: "Enter a valid effective time with a time zone." };
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 100) {
    return { error: "Enter between 1 and 100 receipt lines." };
  }
  const supplier = parseSupplier(body.supplier);
  if ("error" in supplier) return supplier;
  const lines: StockPurchaseLineInput[] = [];
  for (const entry of body.lines as unknown[]) {
    const line = parseLine(entry);
    if ("error" in line) return line;
    lines.push(line.value);
  }
  const receiptTotalMinor = optional(body.receiptTotalMinor, (value) => isAmount(value, -maxStockQuantity - 1));
  if (receiptTotalMinor === undefined) return { error: "Enter a valid receipt total." };
  const pantMinor = optional(body.pantMinor, (value) => isAmount(value));
  if (pantMinor === undefined) return { error: "Enter a valid receipt pant." };
  const returnedPantMinor = optional(body.returnedPantMinor, (value) => isAmount(value));
  if (returnedPantMinor === undefined) return { error: "Enter a valid returned pant." };
  const note = parseNote(body.note);
  if (note === undefined) return { error: "Receipt note must contain 1 to 1000 characters." };
  const backdatingReason = parseReason(body.backdatingReason);
  if (backdatingReason === undefined) return { error: `The reason must contain at most ${maxReasonLength} characters.` };
  return {
    value: {
      effectiveAt, supplier: supplier.value, lines, receiptTotalMinor, pantMinor, returnedPantMinor: returnedPantMinor ?? 0, note,
      backdatingReason,
    },
  };
}

const isQuantity: Check<number> = (value): value is number => isAmount(value);
const isSignedQuantity: Check<number> = (value): value is number => isInteger(value) && Math.abs(value) <= maxStockQuantity;
const isCost: Check<number> = (value): value is number => isFiniteNumber(value) && value >= 0;

const summaryFields = {
  id: isRecordId,
  status: oneOf("saved", "void"),
  effectiveAt: isTimestamp,
  recordedAt: isTimestamp,
  supplier: nullable(isSupplier),
} satisfies FieldChecks<StockPurchaseSummary>;

export function isStockPurchaseSummary(value: unknown): value is StockPurchaseSummary {
  return hasFields<StockPurchaseSummary>(value, summaryFields);
}

const isMovement: Check<StockMovement> = (value): value is StockMovement => hasFields<StockMovement>(value, {
  productId: isRecordId,
  bottleId: nullable(isRecordId),
  quantity: isSignedQuantity,
  unitCostMinor: isCost,
  balanceBefore: isSignedQuantity,
  balanceAfter: isSignedQuantity,
  averageCostAfterMinor: isCost,
});

const isLine: Check<StockPurchase["lines"][number]> = (value): value is StockPurchase["lines"][number] =>
  hasFields<StockPurchase["lines"][number]>(value, {
    id: isRecordId,
    productId: isRecordId,
    quantity: isQuantity,
    unitsPerPack: nullable(isQuantity),
    netAmountMinor: isQuantity,
    pantMinor: nullable(isQuantity),
    note: nullable(isString),
  });

export function isStockPurchase(value: unknown): value is StockPurchase {
  return hasFields<StockPurchase>(value, {
    ...summaryFields,
    accountId: nullable(isRecordId),
    savedBy: nullable(isString),
    backdatingReason: nullable(isString),
    voidedAt: nullable(isTimestamp),
    voidedBy: nullable(isString),
    voidReason: nullable(isString),
    receiptTotalMinor: nullable((value): value is number => isAmount(value, -maxStockQuantity - 1)),
    pantMinor: nullable(isQuantity),
    returnedPantMinor: isQuantity,
    note: nullable(isString),
    lines: arrayOf(isLine),
    movements: arrayOf(isMovement),
  });
}

export const isStockPurchaseList: Check<StockPurchaseSummary[]> = arrayOf(isStockPurchaseSummary);
