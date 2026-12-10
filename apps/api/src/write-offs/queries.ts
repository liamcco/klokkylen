import { and, asc, desc, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { WriteOff, WriteOffKind, WriteOffSummary } from "@klokkylen/contracts/write-offs";
import { recordLines, records } from "../db/schema";
import { RequestError } from "../http-input";
import { recordMovements } from "../ledger";

const summaryFields = {
  id: records.id, kind: records.kind, status: records.status, effectiveAt: records.effectiveAt,
  recordedAt: records.recordedAt, reason: records.wasteReason,
};

function serializeSummary({ id, kind, status, effectiveAt, recordedAt, reason }: {
  id: string; kind: string; status: WriteOffSummary["status"]; effectiveAt: Date; recordedAt: Date; reason: WriteOffSummary["reason"];
}): WriteOffSummary {
  return { id, kind: kind as WriteOffKind, status, effectiveAt: effectiveAt.toISOString(), recordedAt: recordedAt.toISOString(), reason };
}

export async function listWriteOffs(db: PostgresJsDatabase, kind: WriteOffKind): Promise<WriteOffSummary[]> {
  const rows = await db.select(summaryFields).from(records).where(eq(records.kind, kind))
    .orderBy(desc(records.effectiveAt), desc(records.recordedAt), desc(records.id));
  return rows.map(serializeSummary);
}

export async function writeOffDetails(db: PostgresJsDatabase, kind: WriteOffKind, id: string): Promise<WriteOff> {
  const [record] = await db.select({
    ...summaryFields,
    note: records.note,
    accountId: records.accountId,
    savedBy: records.actorName,
    backdatingReason: records.backdatingReason,
    voidedAt: records.voidedAt,
    voidedBy: records.voidedByName,
    voidReason: records.voidReason,
  }).from(records).where(and(eq(records.id, id), eq(records.kind, kind)));
  if (!record) throw new RequestError("Record not found.", 404);

  const lines = await db.select({
    id: recordLines.id, productId: recordLines.productId, quantity: recordLines.quantity, note: recordLines.note,
    bottleId: recordLines.bottleId,
  }).from(recordLines).where(eq(recordLines.recordId, id)).orderBy(asc(recordLines.position));
  const movements = (await recordMovements(db, id)).map(({ productId, bottleId, quantity, unitCostMinor, balanceAfter, averageCostAfterMinor }) => ({
    productId, bottleId, quantity, unitCostMinor, balanceBefore: balanceAfter - quantity, balanceAfter, averageCostAfterMinor,
  }));

  const { note, accountId, savedBy, backdatingReason, voidedAt, voidedBy, voidReason } = record;
  return {
    ...serializeSummary(record), accountId, savedBy, backdatingReason, voidedAt: voidedAt?.toISOString() ?? null, voidedBy, voidReason,
    note, lines: lines.map(({ bottleId, ...line }) => ({ ...line, ...(bottleId && { bottleId }) })), movements,
  };
}
