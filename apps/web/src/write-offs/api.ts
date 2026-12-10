import { queryOptions } from "@tanstack/react-query";
import { isWriteOff, isWriteOffList } from "@klokkylen/contracts/write-off-wire";
import { writeOffPaths, type SaveWriteOffBody, type WriteOffErrorCode, type WriteOffKind } from "@klokkylen/contracts/write-offs";
import { ApiError, apiRequest } from "~/shared/api";
import { submitInventoryOperation } from "~/shared/inventory-operation";
import { pageQueryRefresh } from "~/shared/page-query";

const fallback = "Det gick inte att nå svinn och representation. Försök igen.";

const messages: ReadonlyMap<string, string> = new Map<WriteOffErrorCode, string>([
  ["OPERATION_KEY_CONFLICT", "Sparförsöket matchar en tidigare begäran. Kontrollera listan innan du försöker igen."],
  ["INVALID_INPUT", "Kontrollera uppgifterna och försök igen."],
  ["NOT_FOUND", "Händelsen eller drycken finns inte."],
  ["FUTURE_EFFECTIVE_TIME", "Tiden kan vara högst fem minuter fram i tiden."],
  ["REASON_REQUIRED", "Ange en anledning när tiden är mer än 7 dagar bakåt i tiden."],
  ["RECORD_ALREADY_VOID", "Händelsen är redan makulerad."],
]);

async function writeOffRequest<T>(path: string, init?: RequestInit) {
  try {
    return await apiRequest<T>(path, fallback, init);
  } catch (error) {
    if (error instanceof TypeError) throw new Error(fallback, { cause: error });
    if (!(error instanceof ApiError)) throw error;
    const message = messages.get(error.code ?? "") ?? (error.status === 401 || error.status === 403 ? error.message : fallback);
    throw new ApiError(message, error.status, error.code);
  }
}

async function validatedWriteOff<T>(path: string, check: (value: unknown) => value is T, init?: RequestInit): Promise<T> {
  const invalidResponse = () => new ApiError("Det gick inte att läsa uppgifterna. Försök igen.", 502, "INVALID_RESPONSE");
  let data: unknown;
  try {
    data = await writeOffRequest(path, init);
  } catch (error) {
    if (error instanceof SyntaxError) throw invalidResponse();
    throw error;
  }
  if (!check(data)) throw invalidResponse();
  return data;
}

export function writeOffsQuery(kind: WriteOffKind) {
  return queryOptions({
    ...pageQueryRefresh,
    queryKey: ["write-offs", kind],
    queryFn: ({ signal }) => validatedWriteOff(writeOffPaths[kind], isWriteOffList, { signal }),
  });
}

export function writeOffQuery(kind: WriteOffKind, id: string) {
  return queryOptions({
    queryKey: [...writeOffsQuery(kind).queryKey, id],
    queryFn: ({ signal }) => validatedWriteOff(
      writeOffPaths[kind] + writeOffPaths.detail.replace(":id", encodeURIComponent(id)), isWriteOff, { signal },
    ),
    staleTime: pageQueryRefresh.staleTime,
  });
}

export function saveWriteOff(kind: WriteOffKind, body: SaveWriteOffBody) {
  return submitInventoryOperation(writeOffPaths[kind], body, (request) => validatedWriteOff(writeOffPaths[kind], isWriteOff, request));
}
