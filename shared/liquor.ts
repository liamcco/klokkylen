import type { Product } from "./catalogue";
import type { LedgerErrorCode } from "./ledger";

export const liquorPaths = {
  base: "/liquor",
  detail: "/:productId",
  opening: "/bottles/:id/opening",
  emptying: "/bottles/:id/emptying",
} as const;

/** A liquor product in Sprit with the bottles in stock, that is with liquor left in them. */
export type LiquorProduct = Pick<Product, "id" | "name" | "imageUrl" | "tags"> & {
  volumeMl: number | null;
  /** The product's balance: remaining ml summed over its bottles. */
  remainingMl: number;
  opened: number;
  unopened: number;
  /** Some bottle of the product has been emptied. */
  hasPastStock: boolean;
};

export type BottleStatus = "unopened" | "opened" | "empty";

/** A liquor bottle from an Inköp or Stock count, with how much remains in it. */
export type LiquorBottle = {
  id: string;
  /** The record that added the bottle to stock. */
  stockPurchaseId: string | null;
  stockCountId?: string;
  arrivedAt: string;
  volumeMl: number;
  remainingMl: number;
  /** The bottle's own cost excluding pant. */
  costMinor: number;
  status: BottleStatus;
  openedAt: string | null;
  /** The latest saved explicit Öppna, if there is one. */
  openingId: string | null;
  /** The saved Töm record that emptied the bottle. Voiding it restores the remaining ml. */
  emptyingId: string | null;
};

export type LiquorProductDetail = { bottles: LiquorBottle[] };

/** Öppna and Töm take effect now unless an effective time is given. */
export type BottleActionBody = { effectiveAt?: string; backdatingReason?: string | null };

export type BottleActionKind = "bottle-opening" | "bottle-emptying";

/** The saved Öppna or Töm record and the bottle as it is afterwards. */
export type BottleActionResult = { id: string; kind: BottleActionKind; bottle: LiquorBottle };

export type LiquorErrorCode =
  | "OPERATION_KEY_CONFLICT"
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "BOTTLE_ALREADY_OPENED"
  | "BOTTLE_EMPTY"
  | LedgerErrorCode
  | "LIQUOR_UNAVAILABLE"
  | "LIQUOR_REQUEST_FAILED";

export type LiquorErrorBody = { code: LiquorErrorCode; error: string };

export function bottleStatus({ remainingMl, openedAt }: { remainingMl: number; openedAt: unknown }): BottleStatus {
  if (remainingMl <= 0) return "empty";
  return openedAt ? "opened" : "unopened";
}
