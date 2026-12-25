import type { MyStanding as Standing } from "@revo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { MyStanding } from "./MyStanding";

afterEach(() => vi.unstubAllGlobals());

const STANDING: Standing = {
  decisions: [
    {
      id: "d1",
      source: "report",
      kind: "comment",
      outcome: "removed",
      rule: "R3-strike",
      category: "harassment",
      decidedAt: "2026-12-20T10:00:00.000Z",
      until: null,
      undone: false,
      canAppeal: true,
      excerpt: "you drive like my grandma, loser",
    },
  ],
  strikes30: 1,
  suspendedUntil: null,
  next: "strike",
  appealOpen: false,
};

function show(standing: Standing) {
  const asked: { url: string; body: string | null }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      asked.push({ url, body: (init?.body as string) ?? null });
      if (url === "/api/v1/people/me/standing")
        return new Response(JSON.stringify(standing), { status: 200 });
      if (url === "/api/v1/appeals/mine")
        return new Response(JSON.stringify({ appeal: null }), { status: 200 });
      return new Response(null, { status: 204 });
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <MemoryRouter>
          <MyStanding />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return asked;
}

describe("My account standing (ADR 0067)", () => {
  it("shows what was decided and why, and lets me appeal a strike", async () => {
    const asked = show(STANDING);
    await screen.findByText("Removed, with a strike.");
    expect(screen.getByText("Strikes in the last 30 days: 1")).toBeTruthy();
    expect(screen.getByText("Bullying")).toBeTruthy();
    // My own text that was acted on, so I know which one it was.
    expect(screen.getByText("you drive like my grandma, loser")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ask for a review" }));
    fireEvent.change(await screen.findByRole("textbox"), {
      target: { value: "It was banter with my friend" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(asked).toContainEqual({
        url: "/api/v1/appeals",
        body: JSON.stringify({ text: "It was banter with my friend", decisionId: "d1" }),
      }),
    );
  });

  it("says when the account is in good standing", async () => {
    show({ ...STANDING, decisions: [], strikes30: 0 });
    await screen.findByText("Your account is in good standing.");
  });
});
