import { expect, spyOn, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { recordsQuery } from "./api";

test("record log rejects malformed server responses", async () => {
  const fetch = spyOn(globalThis, "fetch").mockResolvedValue(Response.json([{ id: "broken" }]));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    await expect(client.fetchQuery(recordsQuery({}))).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  } finally { client.clear(); fetch.mockRestore(); }
});
