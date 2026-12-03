import { createMiddleware } from "hono/factory";
import { randomUUID } from "node:crypto";

export type TraceVariables = {
  traceId: string;
};

export const traceMiddleware = createMiddleware<{ Variables: TraceVariables }>(async (c, next) => {
  const incoming = c.req.header("x-trace-id");
  const traceparent = c.req.header("traceparent");
  const traceId = incoming ?? traceparent?.split("-")[1] ?? randomUUID().replaceAll("-", "");
  c.set("traceId", traceId);
  c.header("x-trace-id", traceId);
  await next();
});
