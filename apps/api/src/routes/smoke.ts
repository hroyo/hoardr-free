import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { Wave0SmokeInputSchema, Wave0SmokeResultSchema } from "@hoardr/contracts";
import { requireScope, type AuthVariables } from "../middleware/auth.js";
import type { TraceVariables } from "../middleware/trace.js";

export const smokeRoute = createRoute({
  method: "post",
  path: "/v1/smoke",
  operationId: "wave0Smoke",
  request: {
    body: {
      required: true,
      content: {
        "application/json": { schema: Wave0SmokeInputSchema }
      }
    }
  },
  responses: {
    200: {
      description: "Wave 0 REST/MCP parity smoke response",
      content: { "application/json": { schema: Wave0SmokeResultSchema } }
    },
    400: { description: "Invalid arguments" },
    401: { description: "Missing or invalid sender credential" },
    403: { description: "Missing required scope" }
  }
});

export function createSmokeRouter() {
  const router = new OpenAPIHono<{ Variables: AuthVariables & TraceVariables }>();
  router.use("/v1/smoke", requireScope("wave0:smoke"));
  router.openapi(smokeRoute, (c) => {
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
  return router;
}
