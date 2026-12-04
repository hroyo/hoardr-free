import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { getRun, resumeHook, start } from "workflow/api";
import { HookNotFoundError } from "workflow/errors";
import type { AuthVariables } from "../middleware/auth.js";
import { requireScope } from "../middleware/auth.js";
import { helloScanWorkflow, type HelloScanStreamEvent } from "./hello-scan.js";

const workflowScope = "workflow:hello-scan";
const hookTokenPrefix = "hello-scan:";

function jsonObject(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

async function requestJson(request: Request): Promise<Record<string, unknown> | undefined> {
  try {
    return jsonObject(await request.json());
  } catch {
    return undefined;
  }
}

function badRequest(message: string): Response {
  return Response.json({ type: "invalid_workflow_request", message }, { status: 400 });
}

function encodeEvents(stream: ReadableStream<HelloScanStreamEvent>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return stream.pipeThrough(new TransformStream<HelloScanStreamEvent, Uint8Array>({
    transform(chunk, controller) {
      controller.enqueue(encoder.encode(`${JSON.stringify(chunk)}\n`));
    }
  }));
}

/**
 * Internal scaffolding routes for the Wave 3 workflow runtime. They are
 * scope-gated because hook tokens are addressing capabilities, not auth.
 */
export function createWorkflowRoutes() {
  const routes = new Hono<{ Variables: AuthVariables }>();
  routes.post("/hello-scan/start", requireScope(workflowScope), async (c) => {
    const body = await requestJson(c.req.raw);
    if (!body) return badRequest("Expected a JSON object body.");
    const subject = body.subject ?? "scan";
    if (typeof subject !== "string" || subject.trim().length === 0 || subject.length > 120) {
      return badRequest("subject must be a non-empty string of at most 120 characters.");
    }

    const hookToken = `${hookTokenPrefix}${randomUUID()}`;
    const input = { subject, hookToken };
    const run = await start(helloScanWorkflow, [input], {
      experimental_hook: {
        token: hookToken,
        metadata: { scaffold: "hello-scan" }
      }
    });

    return c.json({
      runId: run.runId,
      hookToken,
      streamPath: `/v1/workflows/hello-scan/runs/${encodeURIComponent(run.runId)}/stream`
    }, 202);
  });

  routes.post("/hello-scan/resume", requireScope(workflowScope), async (c) => {
    const body = await requestJson(c.req.raw);
    if (!body) return badRequest("Expected a JSON object body.");
    const token = body.token;
    const approved = body.approved;
    const note = body.note;
    if (typeof token !== "string" || !token.startsWith(hookTokenPrefix) || token.length > 160) {
      return badRequest("token must be a hello-scan hook token.");
    }
    if (typeof approved !== "boolean") return badRequest("approved must be a boolean.");
    if (note !== undefined && (typeof note !== "string" || note.length > 500)) {
      return badRequest("note must be a string of at most 500 characters.");
    }

    try {
      const resumed = await resumeHook(token, {
        approved,
        ...(note !== undefined ? { note } : {})
      });
      return c.json({ status: "resumed", runId: resumed.runId }, 202);
    } catch (error) {
      if (HookNotFoundError.is(error)) {
        return c.json({ type: "workflow_hook_not_found", message: "No active hello-scan hook exists for token." }, 404);
      }
      throw error;
    }
  });

  routes.get("/hello-scan/runs/:runId/stream", requireScope(workflowScope), (c) => {
    const runId = c.req.param("runId");
    if (!runId) return badRequest("runId is required.");
    const startIndexParam = c.req.query("startIndex");
    let startIndex: number | undefined;
    if (startIndexParam !== undefined) {
      startIndex = Number(startIndexParam);
      if (!Number.isInteger(startIndex)) return badRequest("startIndex must be an integer.");
    }

    const readable = getRun(runId).getReadable<HelloScanStreamEvent>({
      ...(startIndex !== undefined ? { startIndex } : {})
    });
    return new Response(encodeEvents(readable), {
      status: 200,
      headers: {
        "content-type": "application/x-ndjson; charset=utf-8",
        "cache-control": "no-store",
        "x-hoardr-workflow-run-id": runId
      }
    });
  });

  return routes;
}
