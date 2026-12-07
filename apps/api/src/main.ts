import app from "./app";

const server = Bun.serve({
  hostname: process.env.API_HOST ?? "127.0.0.1",
  port: Number(process.env.API_PORT ?? 3000),
  fetch: app.fetch,
});

console.log(`API listening on ${server.url}`);
