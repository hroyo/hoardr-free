import { serve } from "@hono/node-server";
import { createApp } from "./app";

const port = Number(process.env.PORT ?? 8787);
const app = createApp();

if (process.env.NODE_ENV !== "test" && !process.env.VERCEL) {
  serve({ fetch: app.fetch, port });
  console.log(`hoardr api listening on :${port}`);
}

export { createApp };
export default app;
