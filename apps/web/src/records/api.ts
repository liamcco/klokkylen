import { recordPaths, type RecordErrorCode, type VoidRecordBody } from "@klokkylen/contracts/ledger";
import { isVoidedRecord } from "@klokkylen/contracts/ledger-wire";
import { ApiError, apiRequest } from "~/shared/api";
import { submitInventoryOperation } from "~/shared/inventory-operation";

const fallback = "Det gick inte att makulera. Försök igen.";

const messages: ReadonlyMap<string, string> = new Map<RecordErrorCode, string>([
  ["OPERATION_KEY_CONFLICT", "Försöket matchar en tidigare begäran. Läs in händelsen igen innan du försöker på nytt."],
  ["INVALID_INPUT", "Anledningen får vara högst 500 tecken."],
  ["NOT_FOUND", "Händelsen finns inte."],
  ["REASON_REQUIRED", "Ange en anledning till makuleringen."],
  ["RECORD_ALREADY_VOID", "Händelsen är redan makulerad."],
]);

/** Voids (Makulera) a saved record of any kind with a reason. */
export async function voidRecord(id: string, body: VoidRecordBody) {
  const path = recordPaths.base + recordPaths.void.replace(":id", encodeURIComponent(id));
  return submitInventoryOperation(path, body, async (request) => {
    let data: unknown;
    try {
      data = await apiRequest(path, fallback, request);
    } catch (error) {
      if (error instanceof TypeError) throw new Error(fallback, { cause: error });
      if (error instanceof SyntaxError) throw invalidResponse();
      if (!(error instanceof ApiError)) throw error;
      const message = messages.get(error.code ?? "") ?? (error.status === 401 || error.status === 403 ? error.message : fallback);
      throw new ApiError(message, error.status, error.code);
    }
    if (!isVoidedRecord(data)) throw invalidResponse();
    return data;
  });
}

function invalidResponse() {
  return new ApiError("Det gick inte att läsa makuleringen. Läs in sidan igen.", 502, "INVALID_RESPONSE");
}
