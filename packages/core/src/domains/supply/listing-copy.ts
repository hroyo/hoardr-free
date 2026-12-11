import { MODEL_ROLES, gatewayGenerationId, gatewayInlineCostMicros, gatewayRoleTags, modelIdFor } from "../../models.js";
import { generateObject } from "ai";
import { z } from "zod";
import { estimateCostMicros } from "../../ports/llm/judge-model-port.js";

export const LISTING_COPY_MODEL = MODEL_ROLES.listingCopy.model;

const listingCopySchema = z.object({
  title: z.string().min(2).max(80).describe("Concise marketplace title — the item, its key material or style trait when visible, nothing else."),
  description: z.string().min(1).max(600).describe("2-4 plain sentences: what the item is, honest visible condition notes, anything the giver mentioned. No salesmanship."),
  pickupWindowHint: z.string().max(120).optional().describe("Only when the giver's note states pickup timing — echo it compactly. Omit otherwise.")
});

export type ListingCopyInput = {
  /** Model-ready jpeg bytes — the same `variants.model` slice the judge reads. */
  images: { bytes: Uint8Array; mediaType: string }[];
  /** The tier-1 battery's measured metadata — authoritative. The copy must
   * never contradict it; it exists to phrase, not to re-judge. */
  itemType: string;
  conditionGrade: string;
  material?: string | undefined;
  sizeClass?: string | undefined;
  carryCrew?: string | undefined;
  note?: string | undefined;
  neighborhood?: string | undefined;
};

export type ListingCopyResult = {
  title: string;
  description: string;
  pickupWindowHint?: string | undefined;
  model: string;
  costMicros: number;
  generationIds: string[];
};

const SYSTEM = [
  "You write concise, honest free-stuff listing copy for Hoardr, a free-stuff exchange.",
  "You are given listing photos, the judge battery's measured metadata (item type, condition, material, carry size), and optionally the giver's own note.",
  "Rules: the measured metadata is authoritative — never contradict it. Describe only what is visible in the photos or stated in the note.",
  "Never invent flaws, qualities, brands, or dimensions. Never mention price — everything is free. Never include contact info, addresses, or instructions to message.",
  "Tone: plain, specific, unhurried. A good neighbor writing a truthful post, not a salesperson.",
  "If the giver's note mentions defects or pickup constraints, weave them in naturally — honesty is the product."
].join(" ");

/**
 * Cheap copywriting pass layered ON TOP of the tier-1 battery extraction —
 * the battery owns the structured vocabulary (it is a decision model and
 * deliberately emits no prose); this pass only phrases what was measured and
 * what is visible. Failure degrades to undefined: the caller falls back to
 * its templated title, so a gateway outage never blocks giving.
 */
export async function generateListingCopy(input: ListingCopyInput, options: { model?: string | undefined } = {}): Promise<ListingCopyResult | undefined> {
  const model = options.model ?? modelIdFor("listingCopy");
  const measuredLines = [
    `item type: ${input.itemType.replaceAll(".", " → ").replaceAll("_", " ")}`,
    `condition: ${input.conditionGrade.replaceAll("_", " ")}`,
    input.material && input.material !== "unknown" ? `material: ${input.material.replaceAll("_", " ")}` : undefined,
    input.sizeClass && input.sizeClass !== "unknown" ? `size: ${input.sizeClass.replaceAll("_", " ")}` : undefined,
    input.carryCrew && input.carryCrew !== "unknown" ? `carry: ${input.carryCrew.replaceAll("_", " ")}` : undefined,
    input.neighborhood ? `pickup area: ${input.neighborhood}` : undefined
  ].filter(Boolean).join("\n");
  const text = [
    "Measured metadata (authoritative — do not contradict):",
    measuredLines,
    input.note?.trim() ? `\nThe giver's note:\n${input.note.trim()}` : "",
    "\nWrite the title and description for this free listing."
  ].join("\n");
  try {
    const result = await generateObject({
      model: model as never,
      schema: listingCopySchema,
      system: SYSTEM,
      messages: [
        {
          role: "user" as const,
          content: [
            { type: "text" as const, text },
            ...input.images.slice(0, 4).map((image) => ({
              type: "image" as const,
              image: image.bytes,
              mediaType: image.mediaType
            }))
          ]
        }
      ],
      providerOptions: gatewayRoleTags("listingCopy"),
      maxRetries: 1
    });
    const inputTokens = result.usage?.inputTokens ?? 0;
    const outputTokens = result.usage?.outputTokens ?? 0;
    const generationId = gatewayGenerationId(result);
    return {
      title: result.object.title.trim(),
      description: result.object.description.trim(),
      ...(result.object.pickupWindowHint?.trim() ? { pickupWindowHint: result.object.pickupWindowHint.trim() } : {}),
      model,
      costMicros: gatewayInlineCostMicros(result) ?? estimateCostMicros(model, inputTokens, outputTokens),
      generationIds: generationId ? [generationId] : []
    };
  } catch (error) {
    const detail = error instanceof Error ? `${error.constructor.name}: ${error.message}` : String(error);
    console.warn(`[listing-copy] generation failed model=${model}: ${detail.slice(0, 400)}`);
    return undefined;
  }
}
