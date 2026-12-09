import { afterAll, expect, test } from "bun:test";
import postgres from "postgres";
import type { WishGroup } from "@klokkylen/contracts/wishes";
import { memberTestApp } from "../auth/member-test-app";

const url = process.env.CATALOGUE_TEST_DATABASE_URL;
const client = url ? postgres(url) : undefined;
afterAll(async () => client?.end());

test.skipIf(!client)("groups Systembolaget links by product, counts each member once, and starts fresh after archive", async () => {
  const { app, signIn } = memberTestApp(client!);
  const admin = await signIn({ admin: true });
  const first = await signIn();
  const second = await signIn();
  const productNumber = String(Date.now());
  const canonical = `https://www.systembolaget.se/produkt/ol/test-ipa-${productNumber}/`;
  const short = `https://systembolaget.se/produkt/kategori/${productNumber}`;
  const submit = (member: typeof first, productUrl: string) => member.request("/wishes/submit", "POST", { productUrl });
  async function read() {
    const response = await admin.request("/wishes");
    expect(response.status).toBe(200);
    return (await response.json() as WishGroup[]).filter((group) => group.productNumber === productNumber);
  }

  expect((await app.request("/api/wishes/submit", { method: "POST" })).status).toBe(401);
  expect((await first.request("/wishes")).status).toBe(403);
  for (const link of [
    `https://www.systembolaget.se.example.com/produkt/ol/ipa-${productNumber}/`,
    `https://other.example@systembolaget.se/produkt/ol/ipa-${productNumber}/`,
    "https://www.systembolaget.se/sortiment/ol/",
    "https://www.systembolaget.se/produkt/ol/ipa/",
    "javascript:alert(1)",
  ]) {
    expect((await submit(first, link)).status).toBe(400);
  }

  expect((await submit(first, canonical + "?utm_source=test")).status).toBe(201);
  const repeated = await Promise.all([submit(first, short), submit(second, short + "#details")]);
  expect(repeated.map(({ status }) => status)).toEqual([201, 201]);
  const groups = await read();
  expect(groups).toMatchObject([{ productNumber, productUrl: canonical, memberCount: 2 }]);
  const archive = `/wishes/${groups[0]!.id}/archive`;
  expect((await second.request(archive, "POST")).status).toBe(403);
  expect((await admin.request(archive, "POST")).status).toBe(200);
  expect(await read()).toEqual([]);

  expect((await submit(second, short)).status).toBe(201);
  const fresh = await read();
  expect(fresh).toMatchObject([{ productNumber, memberCount: 1 }]);
  expect(fresh[0]?.id).not.toBe(groups[0]?.id);
});
