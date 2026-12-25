import { carLabel, carName } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { quoted, textDir } from "./bidi";

const FSI = "\u2068";
const PDI = "\u2069";

describe("textDir: the direction of a piece of user text, from its first letter", () => {
  it("reads Arabic, Latin and mixed text", () => {
    expect(textDir("ما شاء الله، روعة")).toBe("rtl");
    expect(textDir("What wheels are those?")).toBe("ltr");
    expect(textDir("مشوار الجمعة #sundayrun")).toBe("rtl");
    expect(textDir("Is the price negotiable? السعر")).toBe("ltr");
  });

  it("skips numbers, emoji and marks before the first letter", () => {
    expect(textDir("2022 Toyota GR86")).toBe("ltr");
    expect(textDir("🔥 25,000 دينار")).toBe("rtl");
    expect(textDir("#sundayrun")).toBe("ltr");
    expect(textDir("#سباق")).toBe("rtl");
  });

  it("has no direction for text without letters", () => {
    expect(textDir("123 🔥 !!")).toBeUndefined();
    expect(textDir("")).toBeUndefined();
  });
});

describe("quoted: quote marks that fit the text's direction", () => {
  it("uses “ ” for left-to-right text and « » for Arabic", () => {
    expect(quoted("What wheels are those?")).toEqual({ dir: "ltr", text: "“What wheels are those?”" });
    // « and » are mirrored by the browser in right-to-left text, so they always point outwards.
    expect(quoted("ما شاء الله، روعة")).toEqual({ dir: "rtl", text: "«ما شاء الله، روعة»" });
  });
});

describe("carLabel: one car name, the same on every screen", () => {
  it("is year, make, model, as one isolated piece of text", () => {
    expect(carLabel({ year: 2022, make: "Toyota", model: "GR86" })).toBe(`${FSI}2022 Toyota GR86${PDI}`);
  });

  it("has a plain version for drawing inside a <bdi>", () => {
    expect(carName({ year: 2022, make: " Toyota", model: "GR86 " })).toBe("2022 Toyota GR86");
  });

  it("keeps the same order for Arabic names and trims stray spaces", () => {
    expect(carLabel({ year: 1998, make: " تويوتا ", model: "سوبرا " })).toBe(`${FSI}1998 تويوتا سوبرا${PDI}`);
  });
});
