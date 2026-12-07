import type { AppOptions } from "../app";

/** Signs every request in as a Klokkylen admin, for tests of admin work. */
export const signedInAsAdmin: AppOptions = {
  resolveViewer: async () => ({ accountId: null, name: "Test admin", adminAccess: async () => "granted" }),
};
