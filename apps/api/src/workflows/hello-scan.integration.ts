import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resumeHook, start } from "workflow/api";
import { waitForHook } from "@workflow/vitest";
import type { AgentScanStats } from "../realtime/agent-reads.js";
import { helloScanWorkflow, type HelloScanStreamEvent } from "./hello-scan.js";

const scanStatsFixtureKey = "__HOARDR_WORKFLOW_SCAN_STATS_FIXTURE__";

type WorkflowTestGlobal = typeof globalThis & {
  [scanStatsFixtureKey]?: AgentScanStats;
};

const fixture: AgentScanStats = {
  ingestedTotal: 94,
  ingestedLast24h: 17,
  keepersTotal: 3,
  rejectedTotal: 91,
  latestIngestAt: undefined
};

describe("helloScanWorkflow", () => {
  beforeEach(() => {
    (globalThis as WorkflowTestGlobal)[scanStatsFixtureKey] = fixture;
  });

  afterEach(() => {
    delete (globalThis as WorkflowTestGlobal)[scanStatsFixtureKey];
  });

  it("pauses on a hook, resumes with approval, and preserves streamed progress", async () => {
    const hookToken = `hello-scan:test:${randomUUID()}`;
    const run = await start(helloScanWorkflow, [{ subject: "integration", hookToken }]);

    const hook = await waitForHook(run, { token: hookToken, timeout: 10_000 });
    expect(hook.runId).toBe(run.runId);

    await resumeHook(hook.token, { approved: true, note: "ship the scaffold" });
    const result = await run.returnValue;

    expect(result).toEqual({
      subject: "integration",
      stats: fixture,
      approval: { approved: true, note: "ship the scaffold" }
    });

    const events: HelloScanStreamEvent[] = [];
    const reader = run.getReadable<HelloScanStreamEvent>({ startIndex: 0 }).getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        events.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    expect(events).toEqual([
      { type: "started", subject: "integration" },
      { type: "scan-stats", stats: fixture },
      { type: "approval", approved: true, note: "ship the scaffold" }
    ]);
  });

  it("binds the workflow hook to a token reserved at start time", async () => {
    const hookToken = `hello-scan:start-hook:${randomUUID()}`;
    const run = await start(helloScanWorkflow, [{ subject: "start-hook", hookToken }], {
      experimental_hook: { token: hookToken, metadata: { scaffold: "hello-scan-test" } }
    });

    await resumeHook(hookToken, { approved: false, note: "reserved before execution" });
    const result = await run.returnValue;

    expect(result.approval).toEqual({ approved: false, note: "reserved before execution" });
    expect(result.stats).toEqual(fixture);
  });

});
