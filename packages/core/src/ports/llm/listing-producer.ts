import { generateText } from "ai";
import { estimateCostMicros } from "./judge-model-port.js";
import { MODEL_ROLES, gatewayGenerationId, gatewayInlineCostMicros, gatewayRoleTags, modelIdFor } from "../../models.js";

/** Rung-0 producer of the cascade — a cheap vision-capable chat model. */
export const LISTING_PRODUCER_MODEL = MODEL_ROLES.listingProducer.model;

/** Layer-B open descriptors (TASTE_MATCH_ENGINE §4): the emergent vocabulary
 * Jev's closed spine deliberately cannot measure — design movements, makers,
 * moods — plus a short visual summary the Agent Harness reranks over. */
export type LayerBClaims = {
  /** 3–6 concise snake_case descriptors (tapered_legs, dieter_rams, boucle). */
  vibeTags: string[];
  /** ~15–20 words of factual visual description — the listing's eyes. */
  visualSummary: string;
  /** Atomic checkable factual statements ("solid wood", "no visible damage",
   * "single item") — the cascade's verification surface. */
  claims: string[];
};

const VIBE_TAG_PATTERN = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
const MAX_VIBE_TAGS = 8;
const MAX_CLAIMS = 8;
const MAX_SUMMARY_WORDS = 40;

const SYSTEM = [
  "You are the producer rung of Hoardr's judge cascade. Given a free-stuff listing's photos and text you emit open descriptive vocabulary the decision model's closed taxonomy cannot express.",
  "Return ONE JSON object with exactly these keys:",
  '"vibeTags": 3-6 snake_case descriptors — specific design movements, craft details, makers, materials-as-style, or moods visible or clearly implied (tapered_legs, chrome_cantilever, wabi_sabi, mushroom_lamp). Never generic filler like "nice" or "good_condition".',
  '"visualSummary": one sentence of 15-20 words describing only what is literally visible — object, material, color, condition cues. No salesmanship.',
  '"claims": 3-8 atomic factual statements a checker could verify from the photos and text (e.g. "solid wood construction", "no visible water damage", "single item not a lot"). Each claim must be independently checkable — never bundle two facts.',
  "Output raw JSON only — no markdown fences, no commentary. If the photos show nothing describable, emit empty arrays and an empty summary rather than guessing."
].join("\n");

export type ListingProducerInput = {
  /** Model-ready jpeg bytes — the same `variants.model` slice the judge reads. */
  images: { bytes: Uint8Array; mediaType: string }[];
  title: string;
  description: string;
  /** Measured tier-1 metadata — context for the producer, never verdict input. */
  itemType?: string | undefined;
  conditionGrade?: string | undefined;
};

export type ListingProducerResult = {
  claims: LayerBClaims;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
  generationIds: string[];
};

/** Extract the JSON object from the producer's raw text — the cascade
 * deliberately avoids structured outputs (cookbooks/sde_cascade point 5:
 * forced-valid JSON hides the rare schema-breaking answer). A response that
 * can't be parsed is a producer failure, not a silent pass. */
function parseProducerJson(text: string): Record<string, unknown> | undefined {
  const trimmed = text.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    const parsed: unknown = JSON.parse(trimmed.slice(start, end + 1));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

export function normalizeLayerBClaims(raw: Record<string, unknown>): LayerBClaims {
  const vibeTags = Array.isArray(raw["vibeTags"])
    ? raw["vibeTags"].filter((tag): tag is string => typeof tag === "string").map((tag) => tag.trim().toLowerCase()).filter((tag) => VIBE_TAG_PATTERN.test(tag)).slice(0, MAX_VIBE_TAGS)
    : [];
  const summaryWords = typeof raw["visualSummary"] === "string" ? raw["visualSummary"].trim().split(/\s+/).filter(Boolean) : [];
  const visualSummary = summaryWords.length <= MAX_SUMMARY_WORDS ? summaryWords.join(" ") : summaryWords.slice(0, MAX_SUMMARY_WORDS).join(" ");
  const claims = Array.isArray(raw["claims"])
    ? raw["claims"].filter((claim): claim is string => typeof claim === "string").map((claim) => claim.trim()).filter((claim) => claim.length >= 4 && claim.length <= 200).slice(0, MAX_CLAIMS)
    : [];
  return { vibeTags: [...new Set(vibeTags)], visualSummary, claims: [...new Set(claims)] };
}

/**
 * Produce the Layer-B claims — the permanent producer role (§4). Cheap vision
 * model, raw-text JSON, parse-or-fail: a schema-breaking answer surfaces as
 * undefined instead of being coerced. Failure degrades to undefined — the
 * caller simply records no layerB block.
 */
export async function produceLayerBClaims(input: ListingProducerInput, options: { model?: string | undefined } = {}): Promise<ListingProducerResult | undefined> {
  const model = options.model ?? modelIdFor("listingProducer");
  const measured = [
    input.itemType ? `measured item type: ${input.itemType.replaceAll(".", " → ").replaceAll("_", " ")}` : undefined,
    input.conditionGrade ? `measured condition: ${input.conditionGrade.replaceAll("_", " ")}` : undefined
  ].filter(Boolean).join("\n");
  const prompt = [
    measured ? `${measured}\n` : "",
    `title: ${input.title}\n\ndescription: ${input.description}`
  ].join("");
  try {
    const result = await generateText({
      model: model as never,
      system: SYSTEM,
      messages: [
        {
          role: "user" as const,
          content: [
            { type: "text" as const, text: prompt },
            ...input.images.slice(0, 4).map((image) => ({
              type: "image" as const,
              image: image.bytes,
              mediaType: image.mediaType
            }))
          ]
        }
      ],
      providerOptions: gatewayRoleTags("listingProducer"),
      maxRetries: 1
    });
    const parsed = parseProducerJson(result.text);
    if (!parsed) return undefined;
    const claims = normalizeLayerBClaims(parsed);
    if (claims.vibeTags.length === 0 && claims.claims.length === 0 && claims.visualSummary.length === 0) return undefined;
    const inputTokens = result.usage?.inputTokens ?? 0;
    const outputTokens = result.usage?.outputTokens ?? 0;
    const generationId = gatewayGenerationId(result);
    return { claims, model, inputTokens, outputTokens, costMicros: gatewayInlineCostMicros(result) ?? estimateCostMicros(model, inputTokens, outputTokens), generationIds: generationId ? [generationId] : [] };
  } catch (error) {
    const detail = error instanceof Error ? `${error.constructor.name}: ${error.message}` : String(error);
    console.warn(`[listing-producer] generation failed model=${model}: ${detail.slice(0, 400)}`);
    return undefined;
  }
}

export type LayerBFlaggedClaim = { claim: string; judgeVerdict: number | "refused" };

const REPRODUCE_SYSTEM = [
  SYSTEM,
  "",
  "Re-production pass: the verifier scored each claim below against the actual photos.",
  "A low score means the pixels did NOT support the claim — rewrite it to match what is actually visible, or drop it if nothing defensible remains.",
  "Respond with the same JSON shape but ONLY the claims array: {\"claims\": [...]} — revised claims grounded in the photos, nothing re-asserted without new evidence."
].join("\n");

/**
 * Cascade rung 2 — the reasoner re-produces claims the Jev verifier flagged,
 * with the raw verdict as evidence. Returns revised claims grounded in what
 * the photos actually support; a claim with no defensible revision is dropped.
 */
export async function reproduceLayerBClaims(input: ListingProducerInput, flagged: LayerBFlaggedClaim[], options: { model?: string | undefined } = {}): Promise<{ claims: string[]; costMicros: number; generationIds: string[] } | undefined> {
  if (flagged.length === 0) return undefined;
  const model = options.model ?? modelIdFor("listingReproducer");
  const flaggedText = flagged.map((flag) => `- "${flag.claim}" — verifier scored ${flag.judgeVerdict === "refused" ? "refused (could not judge)" : `${flag.judgeVerdict.toFixed(2)}/1.00`}`).join("\n");
  const prompt = [
    `title: ${input.title}\n\ndescription: ${input.description}\n\nflagged claims:\n${flaggedText}`
  ].join("");
  try {
    const result = await generateText({
      model: model as never,
      system: REPRODUCE_SYSTEM,
      messages: [
        {
          role: "user" as const,
          content: [
            { type: "text" as const, text: prompt },
            ...input.images.slice(0, 4).map((image) => ({
              type: "image" as const,
              image: image.bytes,
              mediaType: image.mediaType
            }))
          ]
        }
      ],
      providerOptions: gatewayRoleTags("listingReproducer"),
      maxRetries: 1
    });
    const parsed = parseProducerJson(result.text);
    const claims = normalizeLayerBClaims(parsed ?? {}).claims;
    if (claims.length === 0) return { claims: [], costMicros: 0, generationIds: [] };
    const inputTokens = result.usage?.inputTokens ?? 0;
    const outputTokens = result.usage?.outputTokens ?? 0;
    const generationId = gatewayGenerationId(result);
    return { claims, costMicros: gatewayInlineCostMicros(result) ?? estimateCostMicros(model, inputTokens, outputTokens), generationIds: generationId ? [generationId] : [] };
  } catch (error) {
    const detail = error instanceof Error ? `${error.constructor.name}: ${error.message}` : String(error);
    console.warn(`[listing-producer] re-production failed model=${model}: ${detail.slice(0, 400)}`);
    return undefined;
  }
}
