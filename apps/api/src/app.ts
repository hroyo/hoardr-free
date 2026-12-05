import { OpenAPIHono } from "@hono/zod-openapi";
import { cors } from "hono/cors";
import { senderGateMiddleware, type AuthVariables } from "./middleware/auth.js";
import { traceMiddleware, type TraceVariables } from "./middleware/trace.js";
import { idempotencyMiddleware } from "./middleware/idempotency.js";
import { errorToHttp } from "./middleware/errors.js";
import { createApiRoutes } from "./routes/index.js";
import { smokeRoute } from "./routes/smoke.js";
import { requireScope } from "./middleware/auth.js";
import { createProtectedResourceMetadataHandler, createWave0McpHandler } from "./mcp/registry.js";
import { assertApiLaneConfig, laneRuntimeIdentity } from "./config.js";
import { consentPage, loginPage } from "./routes/oauth-pages.js";
import { createWorkflowRoutes } from "./workflows/routes.js";
import { createAgentChatRoutes } from "./agent-chat/routes.js";

export function createApp(options: { mcpHandler?: (request: Request) => Response | Promise<Response> } = {}) {
  const lane = process.env.NODE_ENV === "test" ? process.env.HOARDR_LANE ?? "test" : assertApiLaneConfig().lane;
  const identity = laneRuntimeIdentity();
  const app = new OpenAPIHono<{ Variables: AuthVariables & TraceVariables }>();

  app.onError((error, c) => errorToHttp(error, c));
  app.use("*", traceMiddleware);
  app.use("/v1/*", cors({
    origin: (origin) => {
      const allowed = (process.env.WEB_APP_ORIGINS ?? "").split(",").map((value) => value.trim()).filter(Boolean);
      return allowed.includes(origin) ? origin : null;
    },
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["authorization", "content-type", "idempotency-key", "x-hoardr-session-token", "x-hoardr-api-key"],
    credentials: true,
    maxAge: 600
  }));
  app.use("*", idempotencyMiddleware);
  app.use("*", senderGateMiddleware);

  app.get("/health", (c) => c.json({ status: "ok", lane, ...identity }));
  app.get("/login", loginPage);
  app.get("/consent", consentPage);
  const mcpHandler = options.mcpHandler ?? createWave0McpHandler();
  app.all("/mcp", (c) => mcpHandler(c.req.raw));
  const metadataHandler = createProtectedResourceMetadataHandler();
  app.get("/.well-known/oauth-protected-resource", (c) => metadataHandler(c.req.raw));
  const apiBaseUrl = (process.env.API_BASE_URL ?? "http://localhost:8787").replace(/\/+$/, "");
  app.get("/.well-known/mcp.json", (c) => c.json({
    $schema: "https://static.modelcontextprotocol.io/schemas/2025-10-17/server.schema.json",
    name: "hoardr",
    description: "Hoardr agent access endpoint. MCP transport and OAuth are live; domain tools are rolling out.",
    version: identity.version,
    remotes: [{ type: "streamable-http", url: `${apiBaseUrl}/mcp` }]
  }, 200, { "Cache-Control": "public, max-age=3600" }));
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
  app.route("/v1/workflows", createWorkflowRoutes());
  app.route("/v1/agent/chat", createAgentChatRoutes());

  app.doc("/openapi.json", {
    openapi: "3.1.0",
    info: { title: "Hoardr API", version: "0.0.0" },
    servers: [{ url: process.env.API_BASE_URL ?? "http://localhost:8787" }]
  });

  return app;
}

export type HoardrApiApp = ReturnType<typeof createApp>;
