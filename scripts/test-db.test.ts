import { expect, test } from "bun:test";

test("test:db fails instead of skipping the database suites when the test database URL is missing", async () => {
  const { CATALOGUE_TEST_DATABASE_URL: _, ...env } = process.env;
  const run = Bun.spawn([process.execPath, "run", "test:db"], {
    cwd: new URL("..", import.meta.url).pathname, env, stdout: "pipe", stderr: "pipe",
  });
  expect(await run.exited).not.toBe(0);
  expect(await new Response(run.stderr).text()).toContain("CATALOGUE_TEST_DATABASE_URL");
});
