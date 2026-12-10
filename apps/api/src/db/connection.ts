import postgres from "postgres";

function optionalPositiveInteger(env: NodeJS.ProcessEnv, name: string) {
  const raw = env[name];
  if (!raw) return undefined;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < 1 || value > 2_147_483_647) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
}

export function openDatabase(env: NodeJS.ProcessEnv) {
  if (!env.DATABASE_URL) return undefined;
  const statementTimeout = optionalPositiveInteger(env, "KLOKKYLEN_DB_STATEMENT_TIMEOUT_MS");
  return postgres(env.DATABASE_URL, {
    connect_timeout: optionalPositiveInteger(env, "KLOKKYLEN_DB_CONNECT_TIMEOUT_SECONDS") ?? 5,
    idle_timeout: optionalPositiveInteger(env, "KLOKKYLEN_DB_IDLE_TIMEOUT_SECONDS") ?? 20,
    max: optionalPositiveInteger(env, "KLOKKYLEN_DB_POOL_MAX") ?? 2,
    ...(statementTimeout && { connection: { statement_timeout: statementTimeout } }),
  });
}
