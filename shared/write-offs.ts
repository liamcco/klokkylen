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

/** Drinks a write-off can record. Liquor is not on the stock ledger yet. */
export function isWriteOffProduct({ kind }: { kind: string }) {
  return kind === "unit";
}

export type WriteOffLine = {
  productId: string;
  /** Units written off, in the drink's stock unit. */
  quantity: number;
  note: string | null;
};

export type SaveWriteOffBody = {
  effectiveAt: string;
  lines: (Pick<WriteOffLine, "productId" | "quantity"> & { note?: string | null })[];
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
  /** Each movement is valued at the average cost on hand when it posted. */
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
