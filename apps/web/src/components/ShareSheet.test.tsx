import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShareTargets } from "@revo/contracts";
import { I18nProvider } from "../i18n";
import { ShareSheet } from "./ShareSheet";

afterEach(() => vi.unstubAllGlobals());

const targets: ShareTargets = {
  people: [
    { id: "p1", name: "Sara", avatarUrl: null, sameCar: "BMW 330i" },
    { id: "p2", name: "Omar", avatarUrl: null, sameCar: null },
  ],
  groups: [{ id: "g1", name: "E46 Club", photoUrl: null, visibility: "public" }],
  onlyGroup: null,
};

function server(body: ShareTargets, onShare = vi.fn()) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/chats/share/targets")) return new Response(JSON.stringify(body));
    if (url.endsWith("/chats/share")) {
      onShare(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ sent: ["p1"], failed: [], groups: { sent: ["g1"], failed: [] } }));
    }
    return new Response("null");
  });
}

function renderSheet() {
  return render(
    <I18nProvider language="en">
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <ShareSheet kind="post" id="post1" title="My E46" onClose={() => undefined} />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nProvider>,
  );
}

describe("ShareSheet", () => {
  it("shows the server's same-car mark and the groups, and sends people and groups together", async () => {
    const onShare = vi.fn();
    vi.stubGlobal("fetch", server(targets, onShare));
    renderSheet();

    expect(await screen.findByRole("button", { name: "Sara · Also drives a BMW 330i" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Groups" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Sara · Also drives a BMW 330i" }));
    await userEvent.click(screen.getByRole("button", { name: "E46 Club" }));
    await userEvent.click(screen.getByRole("button", { name: "Share to 2" }));

    expect(onShare).toHaveBeenCalledWith({ kind: "post", id: "post1", to: ["p1"], groups: ["g1"] });
    expect(await screen.findByText("Posted")).toBeInTheDocument();
  });

  it("offers only the group when the post must stay in its private group", async () => {
    vi.stubGlobal(
      "fetch",
      server({ people: [], groups: [{ ...targets.groups[0]!, visibility: "private" }], onlyGroup: "g1" }),
    );
    renderSheet();
    expect(
      await screen.findByText("This post is from a private group, so you can only share it there."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Sara")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "E46 Club" })).toBeInTheDocument();
  });
});
