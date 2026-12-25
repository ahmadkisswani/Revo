import type { AiDecision, AiDecisionLog } from "@revo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { AdminReports } from "./AdminReports";

const decision = (over: Partial<AiDecision> = {}): AiDecision & { ownerName: string } => ({
  id: "d1",
  source: "report",
  kind: "post",
  targetId: "p1",
  parentId: null,
  ownerId: "o1",
  ownerName: "Rami",
  reason: "harassment",
  category: "harassment",
  outcome: "suspended",
  content: "removed",
  account: "suspension",
  until: "2027-01-01T00:00:00.000Z",
  rule: "R4-suspended",
  why: "Reported as harassment, and the model agrees.",
  flags: ["harassment"],
  scores: { harassment: 0.92 },
  reporters: 3,
  decidedAt: new Date().toISOString(),
  by: "ai",
  undone: false,
  canUndo: false,
  excerpt: "you drive like my grandma",
  ...over,
});

const log = (over: Partial<AiDecisionLog> = {}): AiDecisionLog => ({
  decisions: [decision()],
  waiting: { reports: 2, appeals: 1, total: 3 },
  today: { decided: 5, removed: 2 },
  lastAiAt: new Date(Date.now() - 4 * 60_000).toISOString(),
  canUndo: false,
  humanAppeals: [],
  ...over,
});

afterEach(() => vi.unstubAllGlobals());

function show(log: AiDecisionLog) {
  const asked: { url: string; method: string }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      asked.push({ url, method: init?.method ?? "GET" });
      if (url === "/api/v1/admin/reports") return new Response(JSON.stringify(log), { status: 200 });
      return new Response(null, { status: 204 });
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <MemoryRouter>
          <AdminReports />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return asked;
}

describe("Admin reports: the AI's decision log (ADR 0067)", () => {
  it("shows today's numbers, and each decision in plain words (no rule codes), read-only", async () => {
    show(log());
    await screen.findByText("Another strike after a warning: removed and suspended.");
    expect(screen.getByText("Decided").nextElementSibling?.textContent).toBe("5");
    expect(screen.getByText("Removed").nextElementSibling?.textContent).toBe("2");
    expect(screen.getByText("Waiting").nextElementSibling?.textContent).toBe("3");
    expect(screen.getByText(/Last AI decision/)).toBeTruthy();
    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByText("you drive like my grandma")).toBeTruthy();
    expect(screen.queryByText(/R4-suspended/)).toBeNull();
    for (const name of [/remove/i, /it's fine/i, /suspend/i, /lift/i, /undo/i])
      expect(screen.queryByRole("button", { name })).toBeNull();
    // No appeals waiting: that section is not shown; the emergency part is for the super admin only.
    expect(screen.queryByText("Appeals waiting for you")).toBeNull();
    expect(screen.queryByText("Emergency undo")).toBeNull();
  });

  it("links the person and the content separately", async () => {
    show(log());
    expect((await screen.findByRole("link", { name: "Rami" })).getAttribute("href")).toBe("/people/o1");
    expect(screen.getByRole("link", { name: "Open" }).getAttribute("href")).toBe("/posts/p1");
  });

  it("says so when nothing happened yet", async () => {
    show(log({ decisions: [], today: { decided: 0, removed: 0 }, lastAiAt: null }));
    await screen.findByText("Nothing to show yet");
    expect(screen.getByText("The AI has not decided anything yet")).toBeTruthy();
  });

  it("puts the appeals a person must answer first, with a count", async () => {
    const asked = show(
      log({
        canUndo: true,
        humanAppeals: [
          {
            id: "ap1",
            accountId: "o2",
            name: "Lina",
            text: "Please look again",
            createdAt: new Date().toISOString(),
            rule: "A5-human",
          },
        ],
      }),
    );
    const title = await screen.findByText("Appeals waiting for you");
    expect(title.querySelector(".decisions__count")?.textContent).toBe("1");
    // First card on the page.
    expect(document.querySelector(".decisions > .admin__card")?.className).toContain("decisions__appeals");
    fireEvent.click(screen.getByRole("button", { name: "Accept (lift)" }));
    await waitFor(() => expect(asked).toContainEqual({ url: "/api/v1/admin/appeals/ap1", method: "POST" }));
  });

  it("keeps the emergency undo folded; the switch shows Undo", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const asked = show(log({ decisions: [decision({ canUndo: true })], canUndo: true }));
    await screen.findByText("Emergency undo");
    expect(document.querySelector("details.decisions__emergency")?.hasAttribute("open")).toBe(false);
    fireEvent.click(screen.getByRole("switch", { name: "Show Undo buttons" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo this decision" }));
    await waitFor(() =>
      expect(asked).toContainEqual({ url: "/api/v1/admin/decisions/d1/undo", method: "POST" }),
    );
  });
});
