import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { readHistoryDate, readHistoryRange } from "@klokkylen/contracts/history";
import {
  recordKindLabels, recordKinds, recordPaths,
  type LedgerErrorCode, type RecordActorOption, type RecordErrorBody, type RecordErrorCode, type VoidedRecord,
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

  routes.get("/actors", async (c) => {
    const rows = await db.execute<RecordActorOption>(sql`
      select coalesce(r.account_id::text, 'name:' || r.actor_name) as value,
        coalesce(nullif(btrim(max(account.display_name)), ''), max(nullif(btrim(r.actor_name), '')), 'Admin') as label
      from klokkylen.records r left join klokkylen.accounts account on account.id = r.account_id
      where r.account_id is not null or nullif(btrim(r.actor_name), '') is not null
      group by coalesce(r.account_id::text, 'name:' || r.actor_name)
    `);
    return c.json([...rows].sort((a, b) => a.label.localeCompare(b.label, "sv-SE")));
  });

  routes.get("/", async (c) => {
    const kinds = [...c.req.queries("kind") ?? []];
    const products = [...c.req.queries("product") ?? [], ...c.req.queries("productId") ?? []];
    const tags = [...c.req.queries("tag") ?? []];
    const by = [...c.req.queries("by") ?? []];
    const status = c.req.query("status");
    const range = readHistoryRange(c.req.query("range") ?? "all");
    const from = c.req.query("from");
    const through = c.req.query("through");
    const q = c.req.query("q")?.replaceAll("\0", "").trim().slice(0, 100);
    const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 50) || 50, 1), 500);
    if (kinds.some((kind) => !(recordKinds as readonly string[]).includes(kind))) throw new RequestError("Invalid record kind.");
    if (status && status !== "saved" && status !== "void") throw new RequestError("Invalid record status.");
    if (!range) throw new RequestError("Invalid range.");
    if ((from && !readHistoryDate(from)) || (through && !readHistoryDate(through))) throw new RequestError("Invalid date.");
    products.forEach(recordId);
    by.filter((value) => !value.startsWith("name:")).forEach(recordId);
    const list = (values: string[], cast: string) =>
      sql`array[${sql.join(values.map((value) => sql`${value}`), sql`, `)}]::${sql.raw(cast)}[]`;
    const actorIds = by.filter((value) => !value.startsWith("name:"));
    const actorNames = by.filter((value) => value.startsWith("name:")).map((value) => value.slice(5));
    const hours = range === "all" ? undefined : range === "24h" ? 24 : Number(range) * 24;
    const needle = q ? q.toLocaleLowerCase("sv-SE") : undefined;
    const matchingKinds = needle ? recordKinds.filter((kind) => recordKindLabels[kind].toLocaleLowerCase("sv-SE").includes(needle)) : [];
    const rows = await db.execute(sql`
      select r.id, r.kind, r.status, r.effective_at as "effectiveAt", r.recorded_at as "recordedAt",
        r.actor_name as "savedBy", supplier.name as "supplierName", r.voided_at as "voidedAt", r.voided_by_name as "voidedBy", r.void_reason as "voidReason",
        exists (select 1 from klokkylen.empty_reports er where er.count_id = r.id) as "fromReport",
        prod.names as "productNames", price.amount_minor as "priceMinor"
      from klokkylen.records r
      left join klokkylen.suppliers supplier on supplier.id = r.supplier_id
      left join klokkylen.price_records price on price.record_id = r.id
      left join lateral (
        select coalesce(array_agg(distinct p.name order by p.name), '{}') as names, coalesce(array_agg(distinct p.id), '{}') as ids
        from (
          select l.product_id from klokkylen.record_lines l where l.record_id = r.id
          union select pr.product_id from klokkylen.price_records pr where pr.record_id = r.id
          union select m.product_id from klokkylen.stock_movements m where m.record_id = r.id
          union select (v->>'productId')::uuid from jsonb_array_elements(coalesce(r.voided_movements, '[]'::jsonb)) v
        ) pid join klokkylen.products p on p.id = pid.product_id
      ) prod on true
      where true
        ${kinds.length ? sql`and r.kind::text = any(${list(kinds, "text")})` : sql``}
        ${status ? sql`and r.status::text = ${status}` : sql``}
        ${hours ? sql`and r.effective_at >= statement_timestamp() - ${hours} * interval '1 hour'` : sql``}
        ${from ? sql`and r.effective_at >= (${from}::date::timestamp at time zone 'Europe/Oslo')` : sql``}
        ${through ? sql`and r.effective_at < ((${through}::date + 1)::timestamp at time zone 'Europe/Oslo')` : sql``}
        ${products.length ? sql`and prod.ids && ${list(products, "uuid")}` : sql``}
        ${tags.length ? sql`and exists (select 1 from klokkylen.product_tags t
          where t.product_id = any(prod.ids) and t.tag_key = any(${list(tags, "text")}))` : sql``}
        ${c.req.query("liquor") === "1" ? sql`and exists (select 1 from klokkylen.products lp
          where lp.id = any(prod.ids) and lp.kind = 'liquor')` : sql``}
        ${by.length ? sql`and ((r.account_id is not null and r.account_id = any(${list(actorIds, "uuid")}))
          or (r.account_id is null and r.actor_name = any(${list(actorNames, "text")})))` : sql``}
        ${needle ? sql`and (
          exists (select 1 from unnest(prod.names) n where strpos(lower(n), ${needle}) > 0)
          or strpos(lower(coalesce(r.actor_name, '')), ${needle}) > 0
          or strpos(lower(coalesce(supplier.name, '')), ${needle}) > 0
          ${matchingKinds.length ? sql`or r.kind::text = any(${list([...matchingKinds], "text")})` : sql``}
        )` : sql``}
      order by r.effective_at desc, r.recorded_at desc, r.id desc
      limit ${limit}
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
