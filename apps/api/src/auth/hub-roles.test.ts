import { expect, test } from "bun:test";
import { hasKlokkylAdminRole, klokkylenRolesClaim } from "./hub-roles";

test("admin needs klokkyl_admin in the Hub klokkylen-roles array", () => {
  expect(hasKlokkylAdminRole({ [klokkylenRolesClaim]: ["klokkyl_admin"] })).toBe(true);
  expect(hasKlokkylAdminRole({})).toBe(false);
  expect(hasKlokkylAdminRole({ [klokkylenRolesClaim]: [] })).toBe(false);
  expect(hasKlokkylAdminRole({ [klokkylenRolesClaim]: "klokkyl_admin" })).toBe(false);
  expect(hasKlokkylAdminRole({ [klokkylenRolesClaim]: ["klokkyl_admin", 1] })).toBe(false);
  expect(hasKlokkylAdminRole({ klokkyl_admin: true })).toBe(false);
});
