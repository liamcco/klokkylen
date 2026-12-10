// Runs the whole test suite against a disposable database. Without one, the database suites would skip and pass.
if (!process.env.CATALOGUE_TEST_DATABASE_URL) {
  console.error("Set CATALOGUE_TEST_DATABASE_URL to a disposable, migrated PostgreSQL database to run the database suites.");
  process.exit(1);
}

const run = Bun.spawn([process.execPath, "test", ...process.argv.slice(2)], { stdio: ["inherit", "inherit", "inherit"] });
process.exit(await run.exited);

export {};
