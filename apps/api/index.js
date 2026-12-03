import "hono";
import app from "./dist/index.js";

if (!app || typeof app.fetch !== "function") {
  throw new Error("API composition did not produce a fetch-capable Hono application.");
}

export default app;
