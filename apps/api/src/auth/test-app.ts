import postgres from "postgres";
import { createApp, type AppOptions } from "../app";

export function createDatabaseTestApp(options: AppOptions) {
  const url = process.env.CATALOGUE_TEST_DATABASE_URL;
  const client = url ? postgres(url) : undefined;
  return {
    app: createApp(client, options),
    available: client !== undefined,
    close: async () => client?.end(),
  };
}
