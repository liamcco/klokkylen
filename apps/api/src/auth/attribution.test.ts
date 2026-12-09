import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import { memberTestApp, testDrink } from "./member-test-app";

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
afterAll(async () => client?.end());

test.skipIf(!client)("attributes original records and corrections to the signed-in accounts and keeps their names at the time of each record", async () => {
  const { signIn } = memberTestApp(client!);
  const original = await signIn({ admin: true, name: "Original Admin" });
  const editor = await signIn({ admin: true, name: "Correcting Admin" });
  const productResponse = await original.request("/products", "POST", testDrink());
  expect(productResponse.status).toBe(201);
  const { id: productId } = await productResponse.json();
  expect((await editor.request(`/products/${productId}/status`, "PATCH", { active: false })).status).toBe(200);
  const countResponse = await original.request("/stock-counts", "POST", {
    countedAt: new Date(Date.now() - 1000).toISOString(),
    items: [{ productId, quantity: 5 }],
    accountId: editor.accountId,
  });
  expect(countResponse.status).toBe(201);
  const count = await countResponse.json();
  expect((await editor.request(`/stock-counts/${count.id}/items/${productId}/corrections`, "POST", {
    revision: 1, quantity: 4,
  })).status).toBe(201);

  const renamed = await signIn({ admin: true, name: "Renamed Admin", subject: original.subject });
  expect(renamed.accountId).toBe(original.accountId);
  const read = async (path: string) => {
    const response = await editor.request(path);
    expect(response.status).toBe(200);
    return response.json();
  };
  expect(await read(`/products/${productId}/changes`)).toMatchObject([
    { action: "deactivate", recordedBy: "Correcting Admin" },
    { action: "register", recordedBy: "Original Admin" },
  ]);
  expect(await read(`/products/${productId}/prices`)).toMatchObject([{ createdBy: "Original Admin" }]);
  expect(await read(`/stock-counts/${count.id}`)).toMatchObject({
    savedBy: "Original Admin",
    items: [{ corrections: [{ correctedBy: "Correcting Admin" }] }],
  });
  expect(await read(`/history/events?at=${encodeURIComponent(count.countedAt)}`)).toMatchObject({
    events: [{ id: count.id, actorName: "Original Admin" }],
  });
});
