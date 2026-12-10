import { expect, test } from "bun:test";
import { supplierChoice } from "./suppliers";

const coop = { id: "7b3e2a10-0000-4000-8000-000000000001", name: "Coop" };

test("typed supplier text picks an existing supplier ignoring case, or adds a new one", () => {
  expect(supplierChoice("", [coop])).toBeNull();
  expect(supplierChoice("   ", [coop])).toBeNull();
  expect(supplierChoice(" coop ", [coop])).toEqual({ id: coop.id });
  expect(supplierChoice("Systembolaget", [coop])).toEqual({ name: "Systembolaget" });
});
