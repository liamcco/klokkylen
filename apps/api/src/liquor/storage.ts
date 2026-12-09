import type { LiquorBottle } from "@klokkylen/contracts/liquor";

// Version 1 JSON in liquor_bottle_history. Event queries also read these persisted fields.
export type StoredBottleState = {
  openedAt: string | null;
  emptiedAt: string | null;
  costMinor: number | null;
};

export type StoredBottleAction = "open" | "empty" | "reverse-opening" | "correct-emptying" | "restore" | "set-cost" | "remove";

export function serializeBottleState({
  openedAt, emptiedAt, costMinor,
}: { openedAt: Date | null; emptiedAt: Date | null; costMinor: number | null }): StoredBottleState {
  return { openedAt: openedAt?.toISOString() ?? null, emptiedAt: emptiedAt?.toISOString() ?? null, costMinor };
}

export function serializeBottleHistory({
  revision, action, previous, reason, recordedAt, recordedBy, accountId,
}: {
  revision: number;
  action: StoredBottleAction;
  previous: StoredBottleState;
  reason: string | null;
  recordedAt: Date;
  recordedBy: string | null;
  accountId: string | null;
}): LiquorBottle["history"][number] & { accountId: string | null } {
  return { revision, action, previous, reason, recordedAt: recordedAt.toISOString(), recordedBy, accountId };
}
