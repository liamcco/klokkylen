import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const directory = new URL("../apps/api/", import.meta.url);
const cwd = fileURLToPath(directory);
const scratch = await mkdtemp(cwd + ".generated-check.");
try {
  const migrations = `${scratch}/drizzle`;
  await cp(new URL("drizzle/", directory), migrations, { recursive: true });
  const before = await readdir(migrations);
  const generate = Bun.spawn([
    process.execPath, "run", "db:generate", "--dialect", "postgresql", "--schema", "./src/db/schema.ts",
    "--out", "./" + migrations.slice(cwd.length),
  ], { cwd, stdout: "inherit", stderr: "inherit" });
  if (await generate.exited !== 0) throw new Error("Migration generation failed.");
  if ((await readdir(migrations)).length !== before.length) {
    throw new Error("The Drizzle schema changed. Generate and review a migration with bun run db:generate.");
  }
} finally {
  await rm(scratch, { recursive: true, force: true });
}
