import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { PostText } from "./PostText";

function show(text: string) {
  const { container } = render(
    <MemoryRouter>
      <p dir="auto">
        <PostText text={text} />
      </p>
    </MemoryRouter>,
  );
  return container.querySelector("p")!;
}

describe("PostText in mixed Arabic and Latin text", () => {
  it("draws each #tag as its own isolated link, so Arabic text can't move the # behind the word", () => {
    const body = show("مشوار الجمعة على طريق البحر الميت 🚗 2 ساعة #sundayrun");
    const link = body.querySelector("a")!;
    expect(link.textContent).toBe("#sundayrun");
    expect(link.getAttribute("href")).toBe("/tags/sundayrun");
    // A left-to-right island: "#sundayrun", never "sundayrun#".
    expect(link.getAttribute("dir")).toBe("ltr");
    expect(body.textContent).toBe("مشوار الجمعة على طريق البحر الميت 🚗 2 ساعة #sundayrun");
  });

  it("gives an Arabic tag in English text a right-to-left island", () => {
    const body = show("Meet at 9pm #سباق_ليلي then coffee #E46");
    const links = [...body.querySelectorAll("a")];
    expect(links.map((a) => [a.textContent, a.getAttribute("dir")])).toEqual([
      ["#سباق_ليلي", "rtl"],
      ["#E46", "ltr"],
    ]);
  });
});
