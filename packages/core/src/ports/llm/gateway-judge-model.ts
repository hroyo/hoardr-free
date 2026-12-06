import { generateText, Output } from "ai";
import {
  buildTier1UserPrompt,
  estimateCostMicros,
  TIER1_SYSTEM_PROMPT,
  TIER1_SYSTEM_PROMPT_CORE,
  Tier1BatteryAnswersSchema,
  Tier1BatteryCoreAnswersSchema,
  emptyTier1CatalogExtraction,
  DEFAULT_JUDGE_MODEL,
  type JudgeModelPort,
  type Tier1BatteryInput,
  type Tier1BatteryResult,
  type Tier1BatteryUsage
} from "./judge-model-port.js";

export type GatewayJudgeModelOptions = {
  /** provider/model ID routed through AI Gateway. Defaults to JUDGE_MODEL env or a cheap small model. */
  model?: string;
  /** Test seam: overrides the generateText implementation. */
  generate?: typeof generateText;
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
  private readonly generate: typeof generateText;
  private readonly now: () => number;

  constructor(options: GatewayJudgeModelOptions = {}) {
    this.model = options.model ?? process.env.JUDGE_MODEL ?? DEFAULT_JUDGE_MODEL;
    this.generate = options.generate ?? generateText;
    this.now = options.now ?? (() => Date.now());
  }

  async runTier1Battery(input: Tier1BatteryInput): Promise<Tier1BatteryResult> {
    const started = this.now();
    const prompt = buildTier1UserPrompt(input);
    const finish = (usageResult: { inputTokens?: number | undefined; outputTokens?: number | undefined }): Tier1BatteryUsage => {
      const inputTokens = usageResult.inputTokens ?? 0;
      const outputTokens = usageResult.outputTokens ?? 0;
      return {
        inputTokens,
        outputTokens,
        latencyMs: Math.max(0, this.now() - started),
        costMicros: estimateCostMicros(this.model, inputTokens, outputTokens),
        model: this.model
      };
    };

    if (input.catalogExtractionEnabled === true) {
      const result = await this.generate({
        // Plain provider/model strings route through AI Gateway.
        model: this.model as never,
        output: Output.object({
          name: "judge_tier1_battery",
          description: "Typed answers about one free-stuff listing. Never a verdict — a deterministic layer decides that.",
          schema: Tier1BatteryAnswersSchema
        }),
        system: TIER1_SYSTEM_PROMPT,
        prompt,
        temperature: 0,
        maxOutputTokens: 1_200
      });
      return { answers: result.output, usage: finish(result.usage) };
    }

    const result = await this.generate({
      model: this.model as never,
      output: Output.object({
        name: "judge_tier1_battery_core",
        description: "Typed answers about one free-stuff listing. Never a verdict — a deterministic layer decides that.",
        schema: Tier1BatteryCoreAnswersSchema
      }),
      system: TIER1_SYSTEM_PROMPT_CORE,
      prompt,
      temperature: 0,
      maxOutputTokens: 800
    });
    return {
      answers: { ...result.output, catalog: emptyTier1CatalogExtraction() },
      usage: finish(result.usage)
    };
  }
}
