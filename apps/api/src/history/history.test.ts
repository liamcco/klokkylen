import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import type { InventoryHistory } from "@klokkylen/contracts/history";
import { createApp } from "../app";
import { signedInAsAdmin } from "../auth/test-access";

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
const app = createApp(client, signedInAsAdmin);
afterAll(async () => client?.end());

test.skipIf(!client)("shows saved record times on the history chart", async () => {
  const at = new Date(Date.now() - 86_400_000).toISOString();
  const monthsAgo = new Date(Date.now() - 180 * 86_400_000).toISOString();
  // These counts can be empty because this test exercises the event feed, independently of the write API.
  const counts = await client!`insert into klokkylen.records (kind, effective_at, recorded_at)
    select 'stock-count', ${at}::timestamptz, ${at}::timestamptz from generate_series(1, 26) returning id`;
  const [olderCount] = await client!`insert into klokkylen.records (kind, effective_at, recorded_at)
    values ('stock-count', ${monthsAgo}::timestamptz, ${monthsAgo}::timestamptz) returning id`;

  const week = await app.request("/api/history?range=7");
  expect(week.status).toBe(200);
  const chart = await week.json() as InventoryHistory;
  expect(chart.points.some((point) => new Date(point.at).toISOString() === monthsAgo)).toBe(false);
  const point = chart.points.find((point) => new Date(point.at).toISOString() === at);
  expect(point?.hasEvent).toBe(true);

  const year = await app.request("/api/history?range=365");
  expect(year.status).toBe(200);
  const yearChart = await year.json() as InventoryHistory;
  expect(yearChart.points.some((point) => new Date(point.at).toISOString() === monthsAgo && point.hasEvent)).toBe(true);

});

test.skipIf(!client)("uses a rolling 24-hour range for the chart", async () => {
  const [within] = await client!`insert into klokkylen.records (kind, effective_at, recorded_at, actor_name)
    values ('stock-count', now() - interval '23 hours', now() - interval '23 hours', '24-hour test') returning id`;
  const [outside] = await client!`insert into klokkylen.records (kind, effective_at, recorded_at, actor_name)
    values ('stock-count', now() - interval '25 hours', now() - interval '25 hours', '24-hour test') returning id`;

  const response = await app.request("/api/history?range=24h");
  expect(response.status).toBe(200);
  const chart = await response.json() as InventoryHistory;
  expect(Date.parse(chart.through) - Date.parse(chart.from)).toBe(24 * 60 * 60 * 1000);
  expect(chart.points.at(0)?.at).toBe(chart.from);
  expect(chart.points.at(-1)?.at).toBe(chart.through);


});
