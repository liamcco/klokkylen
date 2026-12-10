import { expect, test } from "bun:test";
import { readWriteOffsSearch } from "./search";

const id = "b5706cbc-475d-441b-8a8c-a8fc296078d6";

test("reads the kind, an opened record or a new form from the URL, defaulting to Svinn", () => {
  expect(readWriteOffsSearch({})).toEqual({ kind: "waste" });
  expect(readWriteOffsSearch({ kind: "representation", draft: true })).toEqual({ kind: "representation", draft: true });
  expect(readWriteOffsSearch({ kind: "other", record: id })).toEqual({ kind: "waste", record: id });
  expect(readWriteOffsSearch({ record: "not-an-id", draft: "true" })).toEqual({ kind: "waste", draft: true });
});
