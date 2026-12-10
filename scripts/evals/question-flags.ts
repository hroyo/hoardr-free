import type { JevAnswer } from "../../packages/core/src/ports/llm/jev-judge-model.js";

/** Per-question health flag — the "is Jev actually answering this" signal.
 * Dead-zone nouls and flat distributions carry no information. Shared between
 * the anatomy worksheet (HTML chips) and the eval dump (structured output). */
export function questionFlagKind(answer: JevAnswer | undefined): string | undefined {
  if (!answer) return undefined;
  if (answer.type === "refusal") return "refused";
  if (answer.type === "boolean" && Math.abs(answer.probability - 0.5) < 0.15) return "dead zone";
  // The model's own confidence (typesafe providerMetadata) is the calibrated
  // signal; the top-2 margin is the fallback when confidence wasn't returned.
  if ((answer.type === "choice" || answer.type === "score" || (answer.type as string) === "box") && answer.confidence !== undefined) {
    if (answer.confidence < 0.5) return "low conf";
    return undefined;
  }
  if ((answer.type === "choice" || answer.type === "score") && answer.probabilities) {
    const probs = Object.values(answer.probabilities).sort((a, b) => b - a);
    if (probs.length > 1 && probs[0]! - probs[1]! < 0.15) return "flat";
    return "no conf";
  }
  if ((answer.type === "choice" || answer.type === "score") && !answer.probabilities) return "no dist";
  return undefined;
}

export type FlaggedAnswer = {
  key: string;
  flag: string;
  /** Which battery channel produced the answer — pixel-delegated questions
   * report "image" even though the answer object is copied into `answers`. */
  channel: "text" | "image" | "subtype";
  answer: JevAnswer;
};

/** Collect flagged answers from a raw battery — text lane, image slice, and
 * beam-descent subtype calls — deduped by question key (the delegated copy in
 * `answers` is the same object as the image slice's). */
export function collectFlaggedAnswers(raw: { answers: Record<string, JevAnswer>; imageAnswers?: Record<string, JevAnswer>; subcategoryAnswers?: Record<string, JevAnswer> }): FlaggedAnswer[] {
  const out: FlaggedAnswer[] = [];
  const seen = new Set<string>();
  const push = (key: string, answer: JevAnswer, channel: FlaggedAnswer["channel"]) => {
    if (seen.has(key)) return;
    seen.add(key);
    const flag = questionFlagKind(answer);
    if (flag) out.push({ key, flag, channel, answer });
  };
  for (const [key, answer] of Object.entries(raw.imageAnswers ?? {})) push(key, answer, "image");
  for (const [key, answer] of Object.entries(raw.subcategoryAnswers ?? {})) push(key, answer, "subtype");
  for (const [key, answer] of Object.entries(raw.answers)) push(key, answer, "text");
  return out;
}
