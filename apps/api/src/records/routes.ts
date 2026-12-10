import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import {
  recordPaths, type LedgerErrorCode, type RecordErrorBody, type RecordErrorCode, type VoidedRecord,
} from "@klokkylen/contracts/ledger";
import { parseVoidRecordBody } from "@klokkylen/contracts/ledger-wire";
import type { ViewerEnv } from "../auth/viewer";
import { RequestError, readBody, recordId } from "../http-input";
import { InventoryOperationConflict, inventoryOperation, withInventoryOperation } from "../inventory/operations";
import { LedgerError, voidRecord } from "../ledger";

/** HTTP status of each ledger error, shared by every record write. */
export const ledgerErrorStatus: Record<LedgerErrorCode, 400 | 409> = {
  FUTURE_EFFECTIVE_TIME: 400,
  REASON_REQUIRED: 400,
  RECORD_ALREADY_VOID: 409,
};

function failure(code: RecordErrorCode, error: string): RecordErrorBody {
  return { code, error };
}

/** Writes that apply to a record of any kind. */
export function recordRoutes(db: PostgresJsDatabase | undefined) {
  const routes = new Hono<ViewerEnv>();
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  if (!db) return routes.all("*", (c) => c.json(failure("RECORDS_UNAVAILABLE", "Stock database is unavailable."), 503));
  routes.onError((error, c) => {
    if (error instanceof InventoryOperationConflict) return c.json(failure(error.code, error.message), 409);
    if (error instanceof RequestError) {
      return c.json(failure(error.status === 404 ? "NOT_FOUND" : "INVALID_INPUT", error.message), error.status);
    }
    if (error instanceof LedgerError) return c.json(failure(error.code, error.message), ledgerErrorStatus[error.code]);
    return c.json(failure("RECORD_REQUEST_FAILED", "Could not complete the record request."), 500);
  });

  routes.get("/", async (c) => {
    const kind = c.req.query("kind");
    const status = c.req.query("status");
    const productId = c.req.query("productId");
    if (kind && !["stock-purchase", "stock-count", "waste", "representation", "bottle-opening", "bottle-emptying", "price", "sale"].includes(kind)) throw new RequestError("Invalid record kind.");
    if (status && status !== "saved" && status !== "void") throw new RequestError("Invalid record status.");
    if (productId) recordId(productId);
    const rows = await db.execute(sql`
      select r.id, r.kind, r.status, r.effective_at as "effectiveAt", r.recorded_at as "recordedAt",
        r.actor_name as "savedBy", supplier.name as "supplierName", r.voided_at as "voidedAt", r.voided_by_name as "voidedBy", r.void_reason as "voidReason",
        exists (select 1 from klokkylen.empty_reports er where er.count_id = r.id) as "fromReport"
      from klokkylen.records r left join klokkylen.suppliers supplier on supplier.id = r.supplier_id
      where (${kind ?? null}::text is null or r.kind::text = ${kind ?? null})
        and (${status ?? null}::text is null or r.status::text = ${status ?? null})
        and (${productId ?? null}::uuid is null or exists (
          select 1 from klokkylen.stock_movements m where m.record_id = r.id and m.product_id = ${productId ?? null}::uuid
        ) or exists (select 1 from klokkylen.record_lines l where l.record_id = r.id and l.product_id = ${productId ?? null}::uuid
        ) or exists (select 1 from klokkylen.price_records pr where pr.record_id = r.id and pr.product_id = ${productId ?? null}::uuid
        ) or (r.status::text = 'void' and exists (
          select 1 from jsonb_array_elements(coalesce(r.voided_movements, '[]'::jsonb)) m where m->>'productId' = ${productId ?? null}
        )))
      order by r.effective_at desc, r.recorded_at desc, r.id desc
    `);
    return c.json(rows);
  });

  routes.get("/:id", async (c) => {
    const id = recordId(c.req.param("id"));
    const rows = await db.execute(sql`
      select r.id, r.kind, r.status, r.effective_at as "effectiveAt", r.recorded_at as "recordedAt",
        r.actor_name as "savedBy", supplier.name as "supplierName", r.note, r.backdating_reason as "backdatingReason",
        r.voided_at as "voidedAt", r.voided_by_name as "voidedBy", r.void_reason as "voidReason",
        (select jsonb_build_object('productId', pr.product_id, 'amountMinor', pr.amount_minor, 'effectiveDate', pr.effective_date)
          from klokkylen.price_records pr where pr.record_id = r.id) as price,
        (select jsonb_build_object('productId', l.product_id, 'bottleId', l.bottle_id)
          from klokkylen.record_lines l where l.record_id = r.id and r.kind in ('bottle-opening', 'bottle-emptying') limit 1) as "bottleAction",
        exists (select 1 from klokkylen.empty_reports er where er.count_id = r.id) as "fromReport",
        coalesce(r.voided_movements, (select jsonb_agg(jsonb_build_object('productId', m.product_id, 'productName', p.name,
          'bottleId', m.bottle_id, 'quantity', m.quantity, 'balanceBefore', m.balance_after - m.quantity,
          'balanceAfter', m.balance_after) order by m.sequence)
          from klokkylen.stock_movements m join klokkylen.products p on p.id = m.product_id where m.record_id = r.id), '[]'::jsonb) as movements
      from klokkylen.records r left join klokkylen.suppliers supplier on supplier.id = r.supplier_id where r.id = ${id}::uuid
    `);
    if (!rows[0]) throw new RequestError("Record not found.", 404);
    return c.json(rows[0]);
  });

  routes.post(recordPaths.void, async (c) => {
    const id = recordId(c.req.param("id"));
    const parsed = parseVoidRecordBody(await readBody(c));
    if ("error" in parsed) {
      throw parsed.code === "REASON_REQUIRED" ? new LedgerError(parsed.code, parsed.error) : new RequestError(parsed.error);
    }
    const { accountId } = c.get("viewer");
    const { reason } = parsed.value;
    const operation = inventoryOperation(c.req.header("Idempotency-Key"), accountId, "record-void", { id, reason });
    const voided = await withInventoryOperation(db, operation, async (tx): Promise<VoidedRecord> => {
      const row = await voidRecord(tx, { recordId: id, reason, accountId });
      if (!row) throw new RequestError("Record not found.", 404);
      return {
        ...row, status: "void",
        effectiveAt: row.effectiveAt.toISOString(), recordedAt: row.recordedAt.toISOString(), voidedAt: row.voidedAt.toISOString(),
      };
    });
    return c.json(voided);
  });

  return routes;
}
