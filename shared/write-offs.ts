import type { LedgerErrorCode, RecordAudit, RecordStatus, StockMovement } from "./ledger";

/** Svinn (waste) lowers stock with a reason; Representation is drinks given away on CSK's behalf. */
export type WriteOffKind = "waste" | "representation";

/** The URL path each kind is served under, below `/api`. */
export const writeOffPaths = {
  waste: "/waste",
  representation: "/representation",
  detail: "/:id",
} as const;

export const wasteReasons = ["broken", "expired", "spilt"] as const;
export type WasteReason = (typeof wasteReasons)[number];

export const wasteReasonLabels: Record<WasteReason, string> = {
  broken: "Trasig",
  expired: "Utgången",
  spilt: "Spilld",
};

export type WriteOffLine = {
  productId: string;
  bottleId?: string;
  /** Quantity in units for a unit drink, or ml for a bottle. */
  quantity: number;
  note: string | null;
};

export type SaveWriteOffLine = { productId: string; note?: string | null } & (
  { quantity: number; bottleId?: never; amountCl?: never } |
  { bottleId: string; amountCl: number; quantity?: never }
);

export type SaveWriteOffBody = {
  effectiveAt: string;
  lines: SaveWriteOffLine[];
  /** Required for Svinn; not allowed on Representation. */
  reason?: WasteReason;
  note?: string | null;
  /** Required when the effective time is more than 7 days ago. */
  backdatingReason?: string | null;
};

export type WriteOffSummary = {
  id: string;
  kind: WriteOffKind;
  status: RecordStatus;
  effectiveAt: string;
  recordedAt: string;
  reason: WasteReason | null;
};

export type WriteOff = WriteOffSummary & RecordAudit & {
  accountId: string | null;
  note: string | null;
  lines: (WriteOffLine & { id: string })[];
  /** Movements are valued at the average unit cost on hand or the bottle’s own cost per ml. */
  movements: StockMovement[];
};

export type WriteOffErrorCode =
  | "OPERATION_KEY_CONFLICT"
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | LedgerErrorCode
  | "WRITE_OFFS_UNAVAILABLE"
  | "WRITE_OFF_REQUEST_FAILED";

export type WriteOffErrorBody = { code: WriteOffErrorCode; error: string };
