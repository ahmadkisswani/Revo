import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WithMentions } from "./Comments";

function show(text: string) {
  const { container } = render(
    <p dir="auto">
      <WithMentions text={text} />
    </p>,
  );
  return container.querySelector("p")!;
}

describe("WithMentions in mixed Arabic and Latin comments", () => {
  it("draws each @mention as its own left-to-right island: never ahmad_k@", () => {
    const body = show("حلوة @ahmad_k شو رأيك 2 مرات؟");
    const mention = body.querySelector(".mention")!;
    expect(mention.textContent).toBe("@ahmad_k");
    expect(mention.getAttribute("dir")).toBe("ltr");
    expect(body.textContent).toBe("حلوة @ahmad_k شو رأيك 2 مرات؟");
  });

  it("isolates #tags too, with the direction of their word", () => {
    const body = show("سيارة نظيفة #sundayrun @rami.a #سباق");
    const islands = [...body.querySelectorAll("[dir]")].map((e) => [e.textContent, e.getAttribute("dir")]);
    expect(islands).toEqual([
      ["#sundayrun", "ltr"],
      ["@rami.a", "ltr"],
      ["#سباق", "rtl"],
    ]);
    expect(body.textContent).toBe("سيارة نظيفة #sundayrun @rami.a #سباق");
  });
});
