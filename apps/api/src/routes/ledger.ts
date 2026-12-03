import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import { AppendOutboxInputSchema } from "@hoardr/contracts";
import type { AuthVariables } from "../middleware/auth";
import type { TraceVariables } from "../middleware/trace";
import { createOutboxQueueCallback } from "@hoardr/core/ports/queue/outbox-callback";
import { getApiServices } from "../realtime/composition";

type Variables = AuthVariables & TraceVariables;
type ApiContext = Context<{ Variables: Variables }>;
const routes = new Hono<{ Variables: Variables }>();

function invalid(error: ZodError): Response {
  return Response.json({ type: "invalid_arguments", message: "Request body failed contract validation.", issues: error.issues }, { status: 400 });
}

function requireScope(c: ApiContext, scope: string): boolean {
  const principal = c.get("principal");
  return principal.scopes.includes("*") || principal.scopes.includes(scope);
}

function forbidden(c: ApiContext, scope: string) {
  return c.json({ type: "untrusted_sender", message: `Missing required scope: ${scope}` }, 403);
}

function isInternalWorker(c: ApiContext): boolean {
  return c.get("credentialKind") === "internal_worker";
}

function internalOnly(c: ApiContext) {
  return c.json({ type: "untrusted_sender", message: "This ledger operation requires an internal worker credential." }, 403);
}

function canWriteActor(c: ApiContext, actorId: string): boolean {
  return isInternalWorker(c) || c.get("principal").actorId === actorId;
}

async function parseBody<T>(c: ApiContext, schema: z.ZodType<T>): Promise<T | Response> {
  try {
    return schema.parse(await c.req.json());
  } catch (error) {
    if (error instanceof ZodError) return invalid(error);
    throw error;
  }
}

routes.post("/outbox", async (c) => {
  if (!requireScope(c, "ledger:write")) return forbidden(c, "ledger:write");
  const input = await parseBody(c, AppendOutboxInputSchema);
  if (input instanceof Response) return input;
  const services = getApiServices();
  const event = await services.ledger.appendOutbox(c.get("principal").actorId, {
    ...input,
    traceId: input.traceId || c.get("traceId")
  });
  return c.json({ status: "completed", event }, 200);
});

routes.get("/outbox/pending", async (c) => {
  if (!requireScope(c, "ledger:read")) return forbidden(c, "ledger:read");
  if (!isInternalWorker(c)) return internalOnly(c);
  const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? 25)));
  const events = await getApiServices().ledger.listPendingOutbox(new Date(), limit);
  return c.json({ events }, 200);
});


const outboxQueueHandler = createOutboxQueueCallback(async (message) => {
  await getApiServices().outboxDelivery.deliverMessage(message);
});

routes.post("/outbox/consume", async (c) => {
  if (!isInternalWorker(c)) return internalOnly(c);
  return outboxQueueHandler(c.req.raw);
});

routes.post("/outbox/sweep", async (c) => {
  if (!requireScope(c, "ledger:write")) return forbidden(c, "ledger:write");
  if (!isInternalWorker(c)) return internalOnly(c);
  const schema = z.object({ limit: z.number().int().min(1).max(100).optional() });
  const input = await parseBody(c, schema);
  if (input instanceof Response) return input;
  const count = await getApiServices().outboxDelivery.enqueuePending(input.limit ?? 25);
  return c.json({ status: "completed", scanned: count }, 200);
});

const whyInput = z.object({
  actorId: z.string().min(1),
  subjectType: z.string().min(1),
  subjectId: z.string().min(1),
  explanation: z.string().min(1),
  evidenceJson: z.record(z.string(), z.unknown())
});

routes.post("/why", async (c) => {
  if (!requireScope(c, "ledger:write")) return forbidden(c, "ledger:write");
  const input = await parseBody(c, whyInput);
  if (input instanceof Response) return input;
  if (!canWriteActor(c, input.actorId)) return c.json({ type: "untrusted_sender", message: "Cannot write ledger memory for another actor." }, 403);
  const memory = await getApiServices().ledger.appendWhyMemory(input);
  return c.json({ status: "completed", memory }, 200);
});

routes.get("/why/:subjectType/:subjectId", async (c) => {
  if (!requireScope(c, "ledger:read")) return forbidden(c, "ledger:read");
  const memories = await getApiServices().ledger.whyMemoryFor(c.req.param("subjectType"), c.req.param("subjectId"));
  return c.json({ memories }, 200);
});

const trajectoryInput = z.object({
  actorId: z.string().min(1),
  traceId: z.string().min(1),
  metadataJson: z.record(z.string(), z.unknown()),
  transcriptKey: z.string().min(1).optional(),
  expiresAt: z.iso.datetime().optional()
});

routes.post("/trajectories", async (c) => {
  if (!requireScope(c, "ledger:write")) return forbidden(c, "ledger:write");
  const input = await parseBody(c, trajectoryInput);
  if (input instanceof Response) return input;
  if (!canWriteActor(c, input.actorId)) return c.json({ type: "untrusted_sender", message: "Cannot write a trajectory for another actor." }, 403);
  const trajectory = await getApiServices().ledger.appendTrajectory({
    actorId: input.actorId,
    traceId: input.traceId,
    metadataJson: input.metadataJson,
    ...(input.transcriptKey ? { transcriptKey: input.transcriptKey } : {}),
    ...(input.expiresAt ? { expiresAt: input.expiresAt } : {})
  });
  return c.json({ status: "completed", trajectory }, 200);
});

const outcomeInput = z.object({
  eventType: z.enum(["claimed", "passed", "gone", "redeemed", "replied"]),
  subjectType: z.string().min(1),
  subjectId: z.string().min(1),
  traceId: z.string().min(1),
  payload: z.record(z.string(), z.unknown())
});

routes.post("/outcomes", async (c) => {
  if (!requireScope(c, "ledger:write")) return forbidden(c, "ledger:write");
  const input = await parseBody(c, outcomeInput);
  if (input instanceof Response) return input;
  const outcome = await getApiServices().ledger.appendOutcomeEvent(input);
  return c.json({ status: "completed", outcome }, 200);
});


routes.post("/maintenance/cleanup", async (c) => {
  if (!requireScope(c, "ledger:write")) return forbidden(c, "ledger:write");
  if (!isInternalWorker(c)) return internalOnly(c);
  const input = await parseBody(c, z.object({ outboxRetentionDays: z.number().int().min(1).max(365).default(30) }));
  if (input instanceof Response) return input;
  const result = await getApiServices().ledger.cleanup({ outboxRetentionDays: input.outboxRetentionDays });
  return c.json({ status: "completed", ...result }, 200);
});

export const ledgerRoutes = routes;
