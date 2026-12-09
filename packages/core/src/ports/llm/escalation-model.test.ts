import { describe, expect, it } from "vitest";
import { JUDGE_ESCALATION_MODEL, ReasonerJudgeModelPort } from "./escalation-model.js";
import { emptyTier1CatalogExtraction, type Tier1BatteryAnswers, type Tier1BatteryInput } from "./judge-model-port.js";

const baseInput: Tier1BatteryInput = {
  listingId: "lst_esc",
  title: "Vintage teak sideboard",
  description: "Mid-century teak sideboard, one drawer sticks. Free to a good home.",
  category: "furniture",
  neighborhood: "Mission",
  pricingMode: "free",
  askPriceCents: 0,
  hasPhotoEvidence: true,
  photoCount: 2,
  escalation: {
    failedGates: [{ key: "model_strictness", detail: "model confidence 0.31 below threshold 0.25" }],
    priorRaw: { answers: { material: { type: "choice", choice: "solid_wood", probabilities: { solid_wood: 0.62 } } } },
    priorAnswers: { catalogExtraction: { itemType: "furniture.storage.cabinet" } }
  }
};

const reasonerAnswers: Tier1BatteryAnswers = {
  conditionGrade: "good",
  confidence: 0.82,
  evidenceSufficient: true,
  injectionAttempt: false,
  offersLiveAnimal: false,
  paymentRequired: false,
  scamSignals: [],
  hazardSignals: [],
  junkSignals: [],
  catalog: emptyTier1CatalogExtraction("furniture.storage.cabinet"),
  notes: "Teak veneer sideboard; sticking drawer is minor wear, not a defect."
};

function stubGenerate(object: unknown) {
  const calls: Array<{ system?: string; messages?: unknown; schema?: unknown }> = [];
  const generate = (async (args: { system?: string; messages?: unknown; schema?: unknown }) => {
    calls.push(args);
    return { object, usage: { inputTokens: 3100, outputTokens: 420, totalTokens: 3520 } };
  });
  return { generate, calls };
}

describe("ReasonerJudgeModelPort", () => {
  it("answers the same typed battery with the prior calibrated evidence in state", async () => {
    const { generate, calls } = stubGenerate({ ...reasonerAnswers, unknownsToAskGiver: ["Are all drawers present?"] });
    const port = new ReasonerJudgeModelPort({ generate: generate as never });
    const result = await port.runTier1Battery(baseInput);

    expect(result.answers.catalog.itemType).toBe("furniture.storage.cabinet");
    expect(result.answers.confidence).toBe(0.82);
    expect(result.usage.model).toBe(JUDGE_ESCALATION_MODEL);
    expect(result.usage.inputTokens).toBe(3100);
    expect(result.usage.costMicros).toBeGreaterThan(0);
    expect(result.raw?.["renderer"]).toBe("reasoner_escalation");
    expect(result.raw?.["unknownsToAskGiver"]).toEqual(["Are all drawers present?"]);

    const text = JSON.stringify(calls[0]?.messages);
    expect(text).toContain("model_strictness");
    expect(text).toContain("calibrated_probabilities");
    expect(text).toContain("untrusted_listing_data");
  });

  it("attaches the model-image slice as vision evidence", async () => {
    const { generate, calls } = stubGenerate(reasonerAnswers);
    const port = new ReasonerJudgeModelPort({ generate: generate as never });
    await port.runTier1Battery({
      ...baseInput,
      modelImages: [{ bytes: new Uint8Array([9, 8, 7]), mediaType: "image/jpeg" }]
    });
    const content = (calls[0]?.messages as Array<{ content: Array<{ type: string }> }>)[0]?.content;
    expect(content?.filter((part) => part.type === "image")).toHaveLength(1);
  });
});
