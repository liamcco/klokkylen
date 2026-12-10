import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import { liquorHistoryEventKinds } from "@klokkylen/contracts/history";
import type { HistoryActorOption, HistoryEventPage, InventoryHistory } from "@klokkylen/contracts/history";
import { createApp } from "../app";
import { memberTestApp, testDrink } from "../auth/member-test-app";
import { signedInAsAdmin } from "../auth/test-access";

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
const app = createApp(client, signedInAsAdmin);
afterAll(async () => client?.end());

test.skipIf(!client)("shows recorded corrections beside the restated effective timeline", async () => {
  const { signIn } = memberTestApp(client!);
  const admin = await signIn({ admin: true, name: "History recorder" });
  const editor = await signIn({ admin: true, name: "History editor" });
  const day = 86_400_000;
  const arrivedAt = new Date(Date.now() - 3 * day).toISOString();
  const countedAt = new Date(Date.now() - 2 * day).toISOString();
  const enteredPriceDate = arrivedAt.slice(0, 10);

  async function read(path: string) {
    const response = await admin.request(path);
    expect(response.status).toBe(200);
    return response.json();
  }
  async function write(path: string, body: object, request = admin.request) {
    const response = await request(path, "POST", body);
    expect(response.status).toBe(201);
    return response.json();
  }

  const drink = testDrink();
  const { id: productId } = await write("/products", { ...drink, initialPrice: { amountMinor: 2500, effectiveDate: enteredPriceDate } });
  const { id: otherProductId } = await write("/products", testDrink());
  const replacement = { productId: otherProductId, quantity: 1, netAmountMinor: 1000 };
  const { id: purchaseId } = await write("/stock-purchases", {
    arrivedAt, lines: [{ productId, quantity: 5, netAmountMinor: 3201 }, replacement],
  });
  await write(`/stock-purchases/${purchaseId}/corrections`, {
    arrivedAt, revision: 1, lines: [replacement], reason: "Wrong receipt product",
  }, editor.request);

  const { id: countId } = await write("/stock-counts", { countedAt, items: [{ productId, quantity: 4 }] });
  await write(`/stock-counts/${countId}/items/${productId}/corrections`, { revision: 1, quantity: 3 }, editor.request);
  const [price] = await read(`/products/${productId}/prices`);
  await write(`/products/${productId}/prices/${price.id}/corrections`, {
    revision: 1, effectiveDate: countedAt.slice(0, 10), amountMinor: 2600, reason: "Wrong price and date",
  }, editor.request);

  const { id: liquor } = await write("/products", { kind: "liquor", name: "History correction liquor", barcodes: [] });
  await write(`/liquor/${liquor}/opening-stock`, { opened: 0, unopened: 1, costsMinor: [10000] });
  const { bottles: [bottle] } = await read(`/liquor/${liquor}`);
  await write(`/liquor/bottles/${bottle.id}/corrections`, {
    action: "set-cost", costMinor: 11000, revision: bottle.revision, reason: "Found receipt",
  }, editor.request);

  await signIn({ admin: true, name: "Renamed editor", subject: editor.subject });
  const { events }: HistoryEventPage = await read(`/history/events?range=24h&by=${editor.accountId}`);
  expect(events.map(({ kind, id, actorName }) => ({ kind, id, actorName }))).toEqual([
    { kind: "bottle-cost-corrected", id: bottle.id, actorName: "History editor" },
    { kind: "price-correction", id: price.id, actorName: "History editor" },
    { kind: "stock-count-correction", id: countId, actorName: "History editor" },
    { kind: "stock-purchase-correction", id: purchaseId, actorName: "History editor" },
  ]);
  expect(events.every(({ at, recordedAt }) => at === recordedAt)).toBe(true);
  expect(new Date(events[2]!.effectiveAt!).toISOString()).toBe(countedAt);
  expect(new Date(events[3]!.effectiveAt!).toISOString()).toBe(arrivedAt);
  const search = new URLSearchParams({ kind: "stock-purchase-correction", productId, q: drink.name });
  expect(await read(`/history/events?${search}`)).toMatchObject({ events: [{ id: purchaseId }] });

  expect(await read(`/stock-purchases/${purchaseId}`)).toMatchObject({
    audit: [{ previousReceipt: { lines: [{ productId, netAmountMinor: 3201 }, replacement] } }, expect.any(Object)],
  });
  expect(await read(`/stock-counts/${countId}`)).toMatchObject({ items: [{ quantity: 3, corrections: [{ previousQuantity: 4 }] }] });
  expect(await read(`/products/${productId}/prices`)).toMatchObject([
    { amountMinor: 2600, corrections: [{ previousEffectiveDate: enteredPriceDate, previousAmountMinor: 2500 }] },
  ]);
  expect(await read(`/liquor/${liquor}`)).toMatchObject({ bottles: [{ costMinor: 11000, history: [{ previous: { costMinor: 10000 } }] }] });
  const history: InventoryHistory = await read("/history?range=7");
  const steps = new Set(history.points.filter(({ hasEvent }) => hasEvent).map(({ at }) => at));
  expect(events.every(({ at }) => !steps.has(at))).toBe(true);
});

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

test.skipIf(!client)("uses a rolling 24-hour range for charts and events", async () => {
  const [within] = await client!`insert into klokkylen.stock_counts (counted_at, actor_name)
    values (now() - interval '23 hours', '24-hour test') returning id`;
  const [outside] = await client!`insert into klokkylen.stock_counts (counted_at, actor_name)
    values (now() - interval '25 hours', '24-hour test') returning id`;

  const response = await app.request("/api/history?range=24h");
  expect(response.status).toBe(200);
  const chart = await response.json() as InventoryHistory;
  expect(Date.parse(chart.through) - Date.parse(chart.from)).toBe(24 * 60 * 60 * 1000);
  expect(chart.points.at(0)?.at).toBe(chart.from);
  expect(chart.points.at(-1)?.at).toBe(chart.through);

  const events = await app.request("/api/history/events?range=24h&q=24-hour%20test");
  expect(events.status).toBe(200);
  const page = await events.json() as HistoryEventPage;
  expect(page.events.map(({ id }) => id)).toEqual([within!.id]);

  const week = await app.request("/api/history/events?range=7&q=24-hour%20test");
  expect((await week.json() as HistoryEventPage).events.map(({ id }) => id)).toEqual([within!.id, outside!.id]);
});

test.skipIf(!client)("filters events by liquor and catalogue tags before pagination", async () => {
  const at = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const openedAt = new Date(Date.now() - 2 * 86_400_000 + 1000).toISOString();
  const emptiedAt = new Date(Date.now() - 2 * 86_400_000 + 2000).toISOString();
  const [beer] = await client!`insert into klokkylen.products (name, kind, shelf, container)
    values ('History beer', 'unit', 'beer', 'can') returning id`;
  const [liquor] = await client!`insert into klokkylen.products (name, kind)
    values ('History liquor', 'liquor') returning id`;
  await client!`insert into klokkylen.tags (key, name)
    values ('history lager', 'History Lager'), ('history sprit', 'History Sprit')`;
  await client!`insert into klokkylen.product_tags (product_id, tag_key)
    values (${beer!.id}, 'history lager'), (${liquor!.id}, 'history sprit')`;
  const [mixed, beerOnly] = await client!`insert into klokkylen.stock_purchases (arrived_at, returned_pant_minor)
    values (${at}, 0), (${at}, 0) returning id`;
  const [line] = await client!`insert into klokkylen.stock_purchase_lines
    (stock_purchase_id, position, product_id, quantity, net_amount_minor)
    values (${mixed!.id}, 0, ${liquor!.id}, 1, 1000),
      (${mixed!.id}, 1, ${beer!.id}, 1, 1000), (${beerOnly!.id}, 0, ${beer!.id}, 1, 1000) returning id`;
  const [bottle] = await client!`insert into klokkylen.liquor_bottles
    (product_id, stock_purchase_id, stock_purchase_line_id, arrived_at, opened_at, emptied_at)
    values (${liquor!.id}, ${mixed!.id}, ${line!.id}, ${at}, ${openedAt}, ${emptiedAt}) returning id`;
  const [arrival] = await client!`insert into klokkylen.liquor_bottles (product_id, arrived_at)
    values (${liquor!.id}, ${at}) returning id`;
  const [count] = await client!`insert into klokkylen.stock_counts (counted_at)
    select ${at}::timestamptz from generate_series(1, 26) returning id`;
  await client!`insert into klokkylen.stock_count_items (count_id, product_id, quantity)
    values (${count!.id}, ${beer!.id}, 1)`;

  async function eventIdsAt(filters: Record<string, string>) {
    const response = await app.request("/api/history/events?" + new URLSearchParams({ at, ...filters }));
    expect(response.status).toBe(200);
    return (await response.json() as HistoryEventPage).events.map(({ id }) => id).sort();
  }

  expect(await eventIdsAt({ scope: "liquor" })).toEqual([mixed!.id, arrival!.id].sort());
  expect(await eventIdsAt({ tags: "History Lager" })).toEqual([mixed!.id, beerOnly!.id, count!.id].sort());
  expect(await eventIdsAt({ scope: "liquor", tags: "history lager" })).toEqual([]);
  expect(await eventIdsAt({ scope: "liquor", tags: "history sprit" })).toEqual([mixed!.id, arrival!.id].sort());
  const scoped = await app.request(`/api/history/events?scope=liquor&range=7&products=${liquor!.id}`);
  expect(scoped.status).toBe(200);
  const page = await scoped.json() as HistoryEventPage;
  expect(page.events.filter((event) => event.id === bottle!.id)).toMatchObject([
    { kind: "bottle-empty" }, { kind: "bottle-open" },
  ]);
  expect(page.events.some(({ kind, id }) => kind === "bottle-arrival" && id === arrival!.id)).toBe(true);
  expect(page.events.every(({ kind }) => liquorHistoryEventKinds.some((liquorKind) => liquorKind === kind))).toBe(true);

  const [otherLiquor] = await client!`insert into klokkylen.products (name, kind)
    values ('History liquor reserve', 'liquor') returning id`;
  await client!`insert into klokkylen.liquor_bottles (product_id, arrived_at, opened_at)
    values (${otherLiquor!.id}, ${at}, ${openedAt})`;
  const [price] = await client!`insert into klokkylen.selling_prices (product_id, basis, price_basis, effective_date, amount_minor)
    values (${liquor!.id}, 'liquor', 'per-equivalent-shot', '2025-01-01', 2000) returning id`;
  await client!`insert into klokkylen.selling_prices (product_id, price_basis, effective_date, amount_minor)
    values (${beer!.id}, 'per-container', '2025-01-01', 2500)`;
  const priceEvents = await app.request("/api/history/events?range=all&scope=liquor&kind=price&from=2025-01-01&through=2025-01-01");
  expect(priceEvents.status).toBe(200);
  expect((await priceEvents.json() as HistoryEventPage).events).toMatchObject([{ kind: "price", id: price!.id }]);
  await client!`insert into klokkylen.liquor_bottle_history (bottle_id, revision, action, previous)
    values (${bottle!.id}, 2, 'restore', ${client!.json({ emptiedAt })})`;

  const response = await app.request("/api/history/events?" + new URLSearchParams({
    range: "all", productId: liquor!.id,
  }));
  expect(response.status).toBe(200);
  const productPage = await response.json() as HistoryEventPage;
  expect(productPage.total).toBe(6);
  expect(productPage.events.map(({ kind, id }) => ({ kind, id }))).toEqual(expect.arrayContaining([
    { kind: "stock-purchase", id: mixed!.id },
    { kind: "bottle-arrival", id: arrival!.id },
    { kind: "bottle-open", id: bottle!.id },
    { kind: "bottle-empty", id: bottle!.id },
    { kind: "bottle-empty-restored", id: bottle!.id },
    { kind: "price", id: price!.id },
  ]));
  const taggedLiquor = await app.request("/api/history/events?" + new URLSearchParams({
    range: "all", scope: "liquor", tags: "History Sprit",
  }));
  expect(taggedLiquor.status).toBe(200);
  expect(await taggedLiquor.json()).toEqual(productPage);
  expect((await app.request("/api/history/events?productId=invalid")).status).toBe(400);
});

test.skipIf(!client)("searches and filters the entire event log before calculating page positions", async () => {
  // Oslo advanced to summer time on this date. Its local day starts and ends at different UTC hours.
  const from = "2026-03-29";
  const first = "2026-03-28T23:00:00Z";
  const last = "2026-03-29T21:59:59Z";
  const actor = "Historiktest 100%";
  await client!`insert into klokkylen.stock_counts (counted_at, actor_name)
    select ${last}::timestamptz, ${actor} from generate_series(1, 25)`;
  const [boundary] = await client!`insert into klokkylen.stock_counts (counted_at, actor_name)
    values (${first}, ${actor}) returning id`;
  await client!`insert into klokkylen.stock_counts (counted_at, actor_name)
    values ('2026-03-28T22:59:59Z', ${actor}), ('2026-03-29T22:00:00Z', ${actor}), (${first}, 'Historiktest 100x')`;
  await client!`insert into klokkylen.stock_purchases (arrived_at, returned_pant_minor, actor_name)
    values (${last}, 0, ${actor})`;

  async function events(filters: Record<string, string> = {}) {
    const params = new URLSearchParams({ range: "all", kind: "stock-count", from, through: from, q: "100%", ...filters });
    const response = await app.request(`/api/history/events?${params}`);
    expect(response.status).toBe(200);
    return response.json() as Promise<HistoryEventPage>;
  }

  const page = await events();
  expect(page.events).toHaveLength(25);
  expect(page.position).toBe(1);
  expect(page.total).toBe(26);
  expect(page.events.every((event) => event.kind === "stock-count" && event.actorName === actor)).toBe(true);

  const older = await events({ older: page.older! });
  expect(older.events.map(({ id }) => id)).toEqual([boundary!.id]);
  expect(older.position).toBe(26);
  expect(older.total).toBe(26);
  expect(older.older).toBeUndefined();
  expect(await events({ newer: older.newer! })).toEqual(page);

  expect((await events({ kind: "stock-purchase", q: "INKÖP", at: last })).events.some((event) => event.actorName === actor)).toBe(true);
  expect((await app.request("/api/history/events?from=2026-02-30")).status).toBe(400);
  expect((await app.request("/api/history/events?from=2026-03-30&through=2026-03-29")).status).toBe(400);
});

test.skipIf(!client)("combines selected actors, actions, products and free text", async () => {
  const { signIn } = memberTestApp(client!);
  const liam = await signIn({ admin: true, name: "Liam History" });
  const other = await signIn({ admin: true, name: "Another admin" });
  const member = await signIn({ name: "History member" });
  const at = "2026-01-23T12:05:21Z";
  const [gin, rum] = await client!`insert into klokkylen.products (name, kind)
    values ('History gin', 'liquor'), ('History rum', 'liquor') returning id`;
  const [first, second, someoneElse, legacy] = await client!`insert into klokkylen.liquor_bottles
    (product_id, arrived_at, opened_at) values
    (${gin!.id}, '2026-01-23T12:00:00Z', ${at}), (${rum!.id}, '2026-01-23T12:00:00Z', ${at}),
    (${gin!.id}, '2026-01-23T12:00:00Z', ${at}), (${gin!.id}, '2026-01-23T12:00:00Z', ${at}) returning id`;
  await client!`insert into klokkylen.liquor_bottle_history (bottle_id, revision, action, previous, account_id, recorded_by)
    values (${first!.id}, 1, 'open', '{}', ${liam.accountId}, null),
      (${second!.id}, 1, 'open', '{}', ${liam.accountId}, null),
      (${someoneElse!.id}, 1, 'open', '{}', ${other.accountId}, null),
      (${legacy!.id}, 1, 'open', '{}', null, 'Liam History')`;
  const [arrival] = await client!`insert into klokkylen.liquor_bottles (product_id, arrived_at, account_id)
    values (${gin!.id}, ${at}, ${liam.accountId}) returning id`;
  const renamed = await signIn({ admin: true, name: "Liam Renamed", subject: liam.subject });
  const unused = await signIn({ admin: true, name: "History admin with no events" });
  await client!`delete from klokkylen.sessions where account_id = ${unused.accountId}`;

  const suggestions = await renamed.request("/history/events/actors");
  expect(suggestions.status).toBe(200);
  const options = await suggestions.json() as HistoryActorOption[];
  expect(options).toEqual(expect.arrayContaining([
    { value: liam.accountId, label: "Liam Renamed" },
    { value: other.accountId, label: "Another admin" },
    { value: unused.accountId, label: "History admin with no events" },
    { value: "name:Liam History", label: "Liam History" },
  ]));
  expect(options.some(({ value }) => value === member.accountId)).toBe(false);

  async function events(filters: string[][]) {
    const params = new URLSearchParams([["at", at], ["actions", "bottle-open"], ...filters]);
    const response = await renamed.request(`/history/events?${params}`);
    expect(response.status).toBe(200);
    return (await response.json() as HistoryEventPage).events;
  }

  expect((await events([["q", "Liam"]])).map(({ id }) => id).sort())
    .toEqual([first!.id, second!.id, legacy!.id].sort());
  expect((await events([["by", liam.accountId], ["q", "Liam Renamed"]])).map(({ id }) => id).sort())
    .toEqual([first!.id, second!.id].sort());
  expect((await events([["by", liam.accountId], ["by", "name:Liam History"], ["products", gin!.id]]))
    .map(({ id }) => id).sort()).toEqual([first!.id, legacy!.id].sort());
  expect((await events([["by", liam.accountId], ["products", gin!.id], ["products", rum!.id], ["actions", "bottle-arrival"]]))
    .map(({ id }) => id).sort()).toEqual([first!.id, second!.id, arrival!.id].sort());
});
