import { createHook } from "workflow";
import type { AgentScanStats } from "../realtime/agent-reads.js";
import { closeHelloScanProgress, readHelloScanStats, writeHelloScanProgress } from "./hello-scan-steps.js";

export type HelloScanWorkflowInput = {
  subject: string;
  hookToken: string;
};

export type HelloScanApproval = {
  approved: boolean;
  note?: string;
};

export type HelloScanStreamEvent =
  | { type: "started"; subject: string }
  | { type: "scan-stats"; stats: AgentScanStats }
  | { type: "approval"; approved: boolean; note?: string };

export type HelloScanWorkflowResult = {
  subject: string;
  stats: AgentScanStats;
  approval: HelloScanApproval;
};

/**
 * Minimal durable-loop proof for Wave 3: read scan stats in a step, stream
 * progress, suspend on a hook, then resume with the approval payload.
 */
export async function helloScanWorkflow(input: HelloScanWorkflowInput): Promise<HelloScanWorkflowResult> {
  "use workflow";

  await writeHelloScanProgress({ type: "started", subject: input.subject });
  const stats = await readHelloScanStats();
  await writeHelloScanProgress({ type: "scan-stats", stats });

  const approvalHook = createHook<HelloScanApproval>({ token: input.hookToken });
  const approval = await approvalHook;

  await writeHelloScanProgress({
    type: "approval",
    approved: approval.approved,
    ...(approval.note !== undefined ? { note: approval.note } : {})
  });
  await closeHelloScanProgress();

  return { subject: input.subject, stats, approval };
}
