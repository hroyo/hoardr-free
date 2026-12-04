export type IngestCircuitState = {
  windowStartedAt: string;
  ingestCount: number;
  open: boolean;
};

export type IngestCircuitDecision =
  | { action: "allow"; state: IngestCircuitState }
  | { action: "trip"; state: IngestCircuitState; reason: string }
  | { action: "reject_open"; state: IngestCircuitState; reason: string };

export function evaluateIngestCircuit(input: {
  state: IngestCircuitState | undefined;
  nowIso: string;
  batchSize: number;
  maxIngestsPerHour: number;
}): IngestCircuitDecision {
  const now = new Date(input.nowIso).getTime();
  if (Number.isNaN(now)) throw new Error("Circuit breaker nowIso must be a valid ISO timestamp.");
  if (!Number.isInteger(input.batchSize) || input.batchSize < 1) throw new Error("Circuit breaker batchSize must be a positive integer.");
  if (!Number.isInteger(input.maxIngestsPerHour) || input.maxIngestsPerHour < 1) throw new Error("Circuit breaker maxIngestsPerHour must be a positive integer.");

  const hourMs = 60 * 60 * 1000;
  let state = input.state;
  if (state?.open) {
    return { action: "reject_open", state, reason: "ingest circuit is already open for this source" };
  }
  if (!state || now - new Date(state.windowStartedAt).getTime() >= hourMs) {
    state = { windowStartedAt: input.nowIso, ingestCount: 0, open: false };
  }
  if (state.ingestCount + input.batchSize > input.maxIngestsPerHour) {
    const tripped = { ...state, open: true };
    return {
      action: "trip",
      state: tripped,
      reason: `ingest circuit opened: ${state.ingestCount}+${input.batchSize} exceeds ${input.maxIngestsPerHour}/hour`
    };
  }
  return { action: "allow", state: { ...state, ingestCount: state.ingestCount + input.batchSize } };
}
