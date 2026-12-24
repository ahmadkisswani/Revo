import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { I18nProvider } from "../i18n";
import { RetryImage } from "./RetryImage";

describe("RetryImage", () => {
  it("passes the description on to the photo", () => {
    render(
      <I18nProvider language="en">
        <RetryImage src="/photo.jpg" alt="A red Nissan" />
      </I18nProvider>,
    );
    expect(screen.getByRole("img", { name: "A red Nissan" })).toBeInTheDocument();
  });

  it("can be marked as decoration with an empty description", () => {
    const { container } = render(
      <I18nProvider language="en">
        <RetryImage src="/photo.jpg" alt="" />
      </I18nProvider>,
    );
    expect(container.querySelector("img")).toHaveAttribute("alt", "");
  });

  it("needs a description: screen readers must know what the photo shows", () => {
    // @ts-expect-error alt is required
    const missing = <RetryImage src="/photo.jpg" />;
    expect(missing).toBeTruthy();
  });
});
