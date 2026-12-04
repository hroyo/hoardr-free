import { generateObject } from "ai";
import {
  buildTier1UserPrompt,
  estimateCostMicros,
  TIER1_SYSTEM_PROMPT,
  Tier1BatteryAnswersSchema,
  DEFAULT_JUDGE_MODEL,
  type JudgeModelPort,
  type Tier1BatteryInput,
  type Tier1BatteryResult
} from "./judge-model-port.js";

export type GatewayJudgeModelOptions = {
  /** provider/model ID routed through AI Gateway. Defaults to JUDGE_MODEL env or a cheap small model. */
  model?: string;
  /** Test seam: overrides the generateObject implementation. */
  generate?: typeof generateObject;
  /** Test seam: clock. */
  now?: () => number;
};

/**
 * Vercel AI Gateway implementation of the Tier-1 typed battery.
 *
 * Authentication resolution order (per AI Gateway docs):
 *   1. `AI_GATEWAY_API_KEY` env var when set (local scripts, CI, external servers).
 *   2. Vercel deployment OIDC (`VERCEL_OIDC_TOKEN`) when running on Vercel.
 * Neither is resolved here — the `ai` package's gateway provider reads them
 * itself. When neither exists the call fails, and callers (the judge service)
 * degrade to the deterministic-only path rather than crashing.
 *
 * The model gets ZERO tools and the listing text is wrapped in explicit
 * untrusted-data delimiters (capability isolation against prompt injection).
 */
export class GatewayJudgeModelPort implements JudgeModelPort {
  private readonly model: string;
  private readonly generate: typeof generateObject;
  private readonly now: () => number;

  constructor(options: GatewayJudgeModelOptions = {}) {
    this.model = options.model ?? process.env.JUDGE_MODEL ?? DEFAULT_JUDGE_MODEL;
    this.generate = options.generate ?? generateObject;
    this.now = options.now ?? (() => Date.now());
  }

  async runTier1Battery(input: Tier1BatteryInput): Promise<Tier1BatteryResult> {
    const started = this.now();
    const result = await this.generate({
      // Plain provider/model strings route through AI Gateway.
      model: this.model as never,
      schema: Tier1BatteryAnswersSchema,
      schemaName: "judge_tier1_battery",
      schemaDescription: "Typed answers about one free-stuff listing. Never a verdict — a deterministic layer decides that.",
      system: TIER1_SYSTEM_PROMPT,
      prompt: buildTier1UserPrompt(input),
      temperature: 0,
      maxOutputTokens: 800
    });
    const latencyMs = Math.max(0, this.now() - started);
    const inputTokens = result.usage.inputTokens ?? 0;
    const outputTokens = result.usage.outputTokens ?? 0;
    return {
      answers: result.object,
      usage: {
        inputTokens,
        outputTokens,
        latencyMs,
        costMicros: estimateCostMicros(this.model, inputTokens, outputTokens),
        model: this.model
      }
    };
  }
}
