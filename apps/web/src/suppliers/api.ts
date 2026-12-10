import { queryOptions } from "@tanstack/react-query";
import { isSupplier, suppliersPath, type Supplier } from "@klokkylen/contracts/suppliers";
import { ApiError, apiRequest } from "~/shared/api";

const fallback = "Det gick inte att läsa in leverantörerna. Försök igen.";

export const suppliersQuery = queryOptions({
  queryKey: ["suppliers"],
  queryFn: async ({ signal }): Promise<Supplier[]> => {
    const data: unknown = await apiRequest(suppliersPath, fallback, { signal });
    if (!Array.isArray(data) || !data.every(isSupplier)) throw new ApiError(fallback, 502, "INVALID_RESPONSE");
    return data;
  },
  staleTime: 30_000,
});
