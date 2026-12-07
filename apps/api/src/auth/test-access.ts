import type { AppOptions } from "../app";

/** Signs every request in as a Klokkylen admin, for tests of admin work. */
export const signedInAsAdmin: AppOptions = {
  resolveViewer: async () => ({ name: "Test admin", adminAccess: async () => "granted" }),
};
