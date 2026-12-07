import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import type { HistoryEventPage, InventoryHistory } from "../../../../shared/history";
import { createApp } from "../app";
import { signedInAsAdmin } from "../auth/test-access";

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
const app = createApp(client, signedInAsAdmin);
afterAll(async () => client?.end());

test.skipIf(!client)("paginates simultaneous events in both directions and matches chart timestamps", async () => {
  const at = new Date(Date.now() - 86_400_000).toISOString();
  const monthsAgo = new Date(Date.now() - 180 * 86_400_000).toISOString();
  // These counts can be empty because this test exercises the event feed, independently of the write API.
  const counts = await client!`insert into klokkylen.stock_counts (counted_at)
    select ${at}::timestamptz from generate_series(1, 26) returning id`;
  const [olderCount] = await client!`insert into klokkylen.stock_counts (counted_at)
    values (${monthsAgo}::timestamptz) returning id`;

  async function events(query: Record<string, string>) {
    const response = await app.request(`/api/history/events?${new URLSearchParams(query)}`);
    expect(response.status).toBe(200);
    return response.json() as Promise<HistoryEventPage>;
  }

  const week = await app.request("/api/history?range=7");
  expect(week.status).toBe(200);
  const chart = await week.json() as InventoryHistory;
  expect(chart.points.some((point) => new Date(point.at).toISOString() === monthsAgo)).toBe(false);
  const point = chart.points.find((point) => new Date(point.at).toISOString() === at);
  expect(point?.hasEvent).toBe(true);

  const filter = { range: "7", at: point!.at };
  const first = await events(filter);
  expect(first.events).toHaveLength(25);
  expect(first.older).toBeDefined();
  expect(first.newer).toBeUndefined();

  const second = await events({ ...filter, older: first.older! });
  expect(second.events).toHaveLength(1);
  expect(second.older).toBeUndefined();
  expect([...first.events, ...second.events].map(({ id }) => id).sort())
    .toEqual(counts.map(({ id }) => id).sort());
  expect(await events({ ...filter, newer: second.newer! })).toEqual(first);

  const year = await app.request("/api/history?range=365");
  expect(year.status).toBe(200);
  const yearChart = await year.json() as InventoryHistory;
  expect(yearChart.points.some((point) => new Date(point.at).toISOString() === monthsAgo && point.hasEvent)).toBe(true);
  expect((await events({ range: "365", at: monthsAgo })).events[0]?.id).toBe(olderCount?.id);
  expect((await app.request("/api/history/events?older=invalid")).status).toBe(400);
});
