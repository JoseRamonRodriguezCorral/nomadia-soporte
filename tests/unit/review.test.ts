import { describe, expect, it } from "vitest";
import { LOW_CONFIDENCE_THRESHOLD, needsReview } from "@/lib/types";

const base = { classification_status: "classified" as const, ai_confidence: 0.95, ai_injection_suspected: false };

describe("needsReview (marca «Revisar» para el admin)", () => {
  it("un caso claro no se marca", () => {
    expect(needsReview(base)).toBe(false);
  });

  it(`se marca por debajo de ${LOW_CONFIDENCE_THRESHOLD}`, () => {
    expect(needsReview({ ...base, ai_confidence: 0.79 })).toBe(true);
    expect(needsReview({ ...base, ai_confidence: LOW_CONFIDENCE_THRESHOLD })).toBe(false);
  });

  it("se marca siempre que haya sospecha de inyección", () => {
    expect(needsReview({ ...base, ai_injection_suspected: true })).toBe(true);
  });

  it("los no clasificados tienen su propia marca («Sin clasificar»), no «Revisar»", () => {
    expect(needsReview({ ...base, classification_status: "failed", ai_confidence: null })).toBe(false);
    expect(needsReview({ ...base, classification_status: "pending", ai_confidence: null })).toBe(false);
  });
});
