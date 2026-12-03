import { OpenAPIHono } from "@hono/zod-openapi";
import { senderGateMiddleware, type AuthVariables } from "./middleware/auth";
import { traceMiddleware, type TraceVariables } from "./middleware/trace";
import { idempotencyMiddleware } from "./middleware/idempotency";
import { errorToHttp } from "./middleware/errors";
import { createApiRoutes } from "./routes";
import { smokeRoute } from "./routes/smoke";
import { requireScope } from "./middleware/auth";
import { createProtectedResourceMetadataHandler, createWave0McpHandler } from "./mcp/registry";
import { assertApiLaneConfig, laneRuntimeIdentity } from "./config";
import { consentPage, loginPage } from "./routes/oauth-pages";

export function createApp(options: { mcpHandler?: (request: Request) => Response | Promise<Response> } = {}) {
  const lane = process.env.NODE_ENV === "test" ? process.env.HOARDR_LANE ?? "test" : assertApiLaneConfig().lane;
  const identity = laneRuntimeIdentity();
  const app = new OpenAPIHono<{ Variables: AuthVariables & TraceVariables }>();

  app.onError((error, c) => errorToHttp(error, c));
  app.use("*", traceMiddleware);
  app.use("*", idempotencyMiddleware);
  app.use("*", senderGateMiddleware);

  app.get("/health", (c) => c.json({ status: "ok", lane, ...identity }));
  app.get("/login", loginPage);
  app.get("/consent", consentPage);
  const mcpHandler = options.mcpHandler ?? createWave0McpHandler();
  app.all("/mcp", (c) => mcpHandler(c.req.raw));
  const metadataHandler = createProtectedResourceMetadataHandler();
  app.get("/.well-known/oauth-protected-resource", (c) => metadataHandler(c.req.raw));
  app.use("/v1/smoke", requireScope("wave0:smoke"));
  app.openapi(smokeRoute, (c) => {
    const input = c.req.valid("json");
    const principal = c.get("principal");
    const traceId = c.get("traceId");
    return c.json({
      status: "completed",
      echo: input.text,
      principalActorId: principal.actorId,
      traceId,
      verifiedAt: new Date().toISOString()
    }, 200);
  });
  app.route("/", createApiRoutes());

  app.doc("/openapi.json", {
    openapi: "3.1.0",
    info: { title: "Hoardr API", version: "0.0.0" },
    servers: [{ url: process.env.API_BASE_URL ?? "http://localhost:8787" }]
  });

  return app;
}

export type HoardrApiApp = ReturnType<typeof createApp>;
