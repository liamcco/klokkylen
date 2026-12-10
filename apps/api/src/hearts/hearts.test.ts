import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import type { FridgeDrink } from "@klokkylen/contracts/catalogue";
import { memberTestApp, testDrink } from "../auth/member-test-app";

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
afterAll(async () => client?.end());

test.skipIf(!client)("keeps one reversible heart per member and shows each member their own choice", async () => {
  const { app, signIn } = memberTestApp(client!);
  const admin = await signIn({ admin: true });
  const first = await signIn();
  const second = await signIn();
  const created = await admin.request("/products", "POST", testDrink());
  expect(created.status).toBe(201);
  const { id } = await created.json();
  const heart = `/products/fridge/${id}/heart`;
  const read = async (member: typeof first) => {
    const response = await member.request("/products/fridge");
    expect(response.status).toBe(200);
    return (await response.json() as FridgeDrink[]).find((drink) => drink.id === id);
  };

  expect((await app.request("/api" + heart, { method: "PUT" })).status).toBe(401);
  expect(await read(first)).toMatchObject({ availability: "Sold out", hearted: false, heartCount: 0 });
  const repeated = await Promise.all([first.request(heart, "PUT", { hearted: true }), first.request(heart, "PUT", { hearted: true })]);
  expect(repeated.map(({ status }) => status)).toEqual([200, 200]);
  expect(await read(first)).toMatchObject({ hearted: true, heartCount: 1 });
  expect(await read(second)).toMatchObject({ hearted: false, heartCount: 1 });
  expect((await second.request(heart, "PUT", { hearted: true, accountId: first.accountId })).status).toBe(200);
  expect((await admin.request("/stock-purchases", "POST", {
    effectiveAt: new Date().toISOString(), lines: [{ productId: id, quantity: 10, netAmountMinor: 10000 }],
  })).status).toBe(201);
  expect(await read(first)).toMatchObject({ availability: "In stock", hearted: true, heartCount: 2 });
  expect((await first.request(heart, "PUT", { hearted: false })).status).toBe(200);
  expect(await read(first)).toMatchObject({ hearted: false, heartCount: 1 });
  expect(await read(second)).toMatchObject({ hearted: true, heartCount: 1 });
});
