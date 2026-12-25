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
  it("shows what the AI decided and why, with no buttons to act on cases", async () => {
    show({ decisions: [decision()], waiting: { reports: 2, appeals: 1 }, canUndo: false, humanAppeals: [] });
    await screen.findByText("Another strike after a warning: removed and suspended.");
    expect(screen.getByText("Suspended")).toBeTruthy();
    expect(screen.getByText("harassment 0.92")).toBeTruthy();
    expect(screen.getByText(/Reported by 3/)).toBeTruthy();
    expect(screen.getByText("Waiting for the AI: 2 reported, 1 appeals")).toBeTruthy();
    for (const name of [/remove/i, /it's fine/i, /suspend/i, /lift/i, /undo/i])
      expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByText("Emergency undo")).toBeNull();
  });

  it("lets the super admin undo, only after switching on the emergency section", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const asked = show({
      decisions: [decision({ canUndo: true })],
      waiting: { reports: 0, appeals: 0 },
      canUndo: true,
      humanAppeals: [],
    });
    await screen.findByText("Emergency undo");
    expect(screen.queryByRole("button", { name: "Undo this decision" })).toBeNull();
    fireEvent.click(screen.getByLabelText("Show Undo buttons"));
    fireEvent.click(screen.getByRole("button", { name: "Undo this decision" }));
    await waitFor(() =>
      expect(asked).toContainEqual({ url: "/api/v1/admin/decisions/d1/undo", method: "POST" }),
    );
  });

  it("links the person and the content separately", async () => {
    show({ decisions: [decision()], waiting: { reports: 0, appeals: 0 }, canUndo: false, humanAppeals: [] });
    expect((await screen.findByRole("link", { name: "Rami" })).getAttribute("href")).toBe("/people/o1");
    expect(screen.getByRole("link", { name: "Open" }).getAttribute("href")).toBe("/posts/p1");
  });

  it("shows the super admin the appeals a person must answer", async () => {
    const asked = show({
      decisions: [],
      waiting: { reports: 0, appeals: 1 },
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
    });
    await screen.findByText("Please look again");
    expect(
      screen.getByText("A long suspension or a ban: a person looks before it is rejected."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accept (lift)" }));
    await waitFor(() => expect(asked).toContainEqual({ url: "/api/v1/admin/appeals/ap1", method: "POST" }));
  });
});
