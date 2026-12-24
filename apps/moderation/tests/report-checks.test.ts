import { describe, expect, it } from "vitest";
import { decide } from "../src/report-checks";

describe("what the AI does with a report (ADR 0046)", () => {
  it("takes down what is always blocked, whatever the reason given", () => {
    expect(decide("post", ["spam"], ["hate"])).toEqual({ verdict: "removed", category: "hate" });
    expect(decide("comment", ["other"], ["violence/graphic"])).toEqual({
      verdict: "removed",
      category: "violence",
    });
  });
  it("takes down when the model sees exactly what was reported, as a normal strike", () => {
    expect(decide("message", ["harassment"], ["harassment"])).toEqual({
      verdict: "removed",
      category: "words",
    });
    expect(decide("post", ["violence"], ["violence"])).toEqual({ verdict: "removed", category: "words" });
  });
  it("leaves a mismatch or nothing found for an admin", () => {
    expect(decide("post", ["other"], ["violence"])).toEqual({ verdict: "flagged" });
    expect(decide("post", ["harassment"], ["violence"])).toEqual({ verdict: "flagged" });
    expect(decide("listing", ["scam"], [])).toEqual({ verdict: "clean" });
  });
  it("gives a reported person a strike for a serious profile, but never removes them", () => {
    expect(decide("person", ["hate"], ["hate"])).toEqual({ verdict: "strike", category: "hate" });
    expect(decide("person", ["harassment"], ["harassment"])).toEqual({ verdict: "flagged" });
  });
});
