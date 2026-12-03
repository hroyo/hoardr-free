import { createMiddleware } from "hono/factory";

export const idempotencyMiddleware = createMiddleware(async (c, next) => {
  const mutating = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
  const commandRoute = c.req.path.includes("/commands/") || c.req.path === "/v1/smoke";
  if (mutating && commandRoute && !c.req.header("idempotency-key")) {
    return c.json({
      type: "invalid_arguments",
      message: "Mutating commands require an Idempotency-Key header.",
      fieldErrors: { "idempotency-key": ["required"] }
    }, 400);
  }
  await next();
});
