import { extractTags, normalizeTag, splitTags } from "@revo/contracts";
import { describe, expect, it } from "vitest";

describe("hashtags", () => {
  it("finds tags in English and Arabic, without the #", () => {
    expect(extractTags("New wheels on the #E46 today #BMW")).toEqual(["e46", "bmw"]);
    expect(extractTags("سيارتي الجديدة #تويوتا #سوبرا")).toEqual(["تويوتا", "سوبرا"]);
  });

  it("treats different spellings of one tag as the same tag", () => {
    expect(normalizeTag("BMW")).toBe("bmw");
    expect(normalizeTag("تـويـوتا")).toBe("تويوتا"); // stretched letters
    expect(normalizeTag("سُوبْرا")).toBe("سوبرا"); // vowel marks
    expect(extractTags("#bmw #BMW #Bmw")).toEqual(["bmw"]);
  });

  it("ignores things that are not tags", () => {
    expect(extractTags("Room #1, price 5#")).toEqual([]); // numbers only
    expect(extractTags("email me a#b or # alone")).toEqual([]); // # inside a word, # alone
    expect(extractTags("#a")).toEqual([]); // too short
    expect(extractTags(`#${"x".repeat(41)}`)).toEqual([]); // too long
    expect(extractTags(null)).toEqual([]);
  });

  it("keeps at most 10 tags per post", () => {
    const body = Array.from({ length: 15 }, (_, i) => `#tag${i}`).join(" ");
    expect(extractTags(body)).toHaveLength(10);
  });

  it("splits text into words and tags for showing a post", () => {
    expect(splitTags("Love my #E46!")).toEqual([
      { text: "Love my " },
      { text: "#E46", tag: "e46" },
      { text: "!" },
    ]);
  });
});
