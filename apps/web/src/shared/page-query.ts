import type { EnsureQueryDataOptions, QueryClient, QueryKey } from "@tanstack/react-query";

export const pageQueryRefresh = {
  staleTime: 30_000,
  refetchInterval: 30_000,
};

export async function preparePageQuery<Data, Key extends QueryKey>(
  client: QueryClient,
  options: EnsureQueryDataOptions<Data, Error, Data, Key>,
) {
  try {
    await client.ensureQueryData({ ...options, revalidateIfStale: true });
  } catch {
    // The page handles its own query errors and retry controls.
  }
}
