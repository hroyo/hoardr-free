import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 8787);
const app = createApp();
if (!(app instanceof Hono)) {
  throw new Error("API composition did not produce a Hono application.");
}

if (process.env.NODE_ENV !== "test" && !process.env.VERCEL) {
  serve({ fetch: app.fetch, port });
  console.log(`hoardr api listening on :${port}`);
}

export { createApp };
export default app;
