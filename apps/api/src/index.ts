import { serve } from "@hono/node-server";
import { createApp } from "./app";

const port = Number(process.env.PORT ?? 8787);

if (process.env.NODE_ENV !== "test") {
  serve({ fetch: createApp().fetch, port });
  console.log(`hoardr api listening on :${port}`);
}

export { createApp };
