import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ar } from "./ar";
import { en } from "./en";
import { I18nProvider, useI18n, type Language } from "./index";

function Words({ to }: { to?: Language }) {
  const { t, language, setLanguage } = useI18n();
  return (
    <>
      <p>{t("app.loading")}</p>
      <span data-testid="language">{language}</span>
      {to && <button onClick={() => setLanguage(to)}>switch</button>}
    </>
  );
}

afterEach(() => localStorage.clear());

describe("languages", () => {
  it("shows English at once (it is in the main file)", () => {
    render(
      <I18nProvider language="en">
        <Words />
      </I18nProvider>,
    );
    expect(screen.getByText(en["app.loading"])).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute("dir", "ltr");
  });

  it("downloads Arabic when it is needed and shows no English meanwhile", async () => {
    render(
      <I18nProvider language="ar">
        <Words />
      </I18nProvider>,
    );
    expect(screen.queryByText(en["app.loading"])).not.toBeInTheDocument();
    expect(await screen.findByText(ar["app.loading"])).toBeInTheDocument();
    // The page language is set by an effect just after the words render: wait for it.
    await waitFor(() => expect(document.documentElement).toHaveAttribute("lang", "ar"));
    expect(document.documentElement).toHaveAttribute("dir", "rtl");
  });

  it("switches from English to Arabic and remembers it", async () => {
    render(
      <I18nProvider language="en">
        <Words to="ar" />
      </I18nProvider>,
    );
    await act(async () => screen.getByRole("button", { name: "switch" }).click());
    expect(await screen.findByText(ar["app.loading"])).toBeInTheDocument();
    expect(screen.getByTestId("language")).toHaveTextContent("ar");
    expect(localStorage.getItem("revo.language")).toBe("ar");
  });

  it("has the same words in both languages", () => {
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
  });
});

describe("why something can't be posted (ADR 0066)", () => {
  function Problem({ code }: { code: string }) {
    const { error } = useI18n();
    return <p data-testid="problem">{error(code)}</p>;
  }

  it("says the reason and what happened to the account", () => {
    render(
      <I18nProvider language="en">
        <Problem code="content.warning.harassment" />
      </I18nProvider>,
    );
    const text = screen.getByTestId("problem").textContent ?? "";
    expect(text).toContain(en["error.content.reason.harassment"]);
    expect(text).toContain(en["error.content.next.warning"]);
  });

  it("says it in Arabic too", async () => {
    render(
      <I18nProvider language="ar">
        <Problem code="content.suspended.threat" />
      </I18nProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("problem")).toHaveTextContent(ar["error.content.reason.threat"]),
    );
    expect(screen.getByTestId("problem")).toHaveTextContent(ar["error.content.next.suspended"]);
  });

  it("falls back to the general message for a reason it doesn't know", () => {
    render(
      <I18nProvider language="en">
        <Problem code="content.blocked.something-new" />
      </I18nProvider>,
    );
    expect(screen.getByTestId("problem")).toHaveTextContent(en["error.content.blocked"]);
  });

  it("answers self-harm with care and help, never punishment", () => {
    render(
      <I18nProvider language="en">
        <Problem code="content.blocked.self-harm" />
      </I18nProvider>,
    );
    const text = screen.getByTestId("problem").textContent ?? "";
    expect(text).toContain("911");
    expect(text).toContain("someone you trust");
    expect(text).not.toContain("rules");
    expect(text).not.toContain("suspended");
    expect(ar["error.content.blocked.self-harm"]).toContain("911");
  });

  it("says until when the account is suspended, and how to ask for a review", () => {
    render(
      <I18nProvider language="en">
        <Problem code="content.suspended.threat@2027-01-03T10:00:00.000Z" />
      </I18nProvider>,
    );
    const text = screen.getByTestId("problem").textContent ?? "";
    expect(text).toContain(en["error.content.reason.threat"]);
    expect(text).toContain("January 3, 2027");
    expect(text).toContain(en["appeal.open"]);
  });

  it("says when the account is closed for good", () => {
    render(
      <I18nProvider language="en">
        <Problem code="content.suspended.hate@9999-12-31T00:00:00.000Z" />
      </I18nProvider>,
    );
    const text = screen.getByTestId("problem").textContent ?? "";
    expect(text).toContain(en["error.content.next.banned"]);
    expect(text).not.toContain("9999");
  });

  it("has a reason for every kind the server can send", () => {
    for (const reason of [
      "words",
      "hate",
      "sexual",
      "child",
      "violence",
      "harassment",
      "threat",
      "self-harm",
    ])
      expect(`error.content.reason.${reason}` in en).toBe(true);
  });
});
