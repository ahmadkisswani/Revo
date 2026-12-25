import type { AlertGroup, AlertSectionPage } from "@revo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { Alerts } from "./Alerts";

const person = (id: string, name: string) => ({ id, name, avatarUrl: null });
const group = (over: Partial<AlertGroup> & Pick<AlertGroup, "key" | "kind">): AlertGroup => ({
  actors: [person("p1", "Lina")],
  count: 1,
  postId: null,
  group: null,
  snippet: null,
  latestAt: "2026-12-24T09:00:00.000Z",
  unread: false,
  target: { type: "person", id: "p1" },
  ...over,
});

/** What GET /api/v1/alerts/sections sends: sections and folded rows (ADR 0055), in two pages. */
const PAGE_1: AlertSectionPage = {
  sections: [
    {
      key: "new",
      groups: [
        group({
          key: "like:post-1:0",
          kind: "like",
          actors: [person("p3", "Sara"), person("p2", "Omar"), person("p1", "Lina")],
          count: 5,
          postId: "post-1",
          unread: true,
          target: { type: "post", id: "post-1" },
        }),
      ],
    },
    { key: "today", groups: [group({ key: "comment:c1:0", kind: "comment", snippet: "Clean build" })] },
  ],
  nextCursor: "next",
  timeZone: "Asia/Amman",
  hasUnread: true,
  moreHistory: false,
};
const PAGE_2: AlertSectionPage = {
  sections: [
    {
      key: "today",
      groups: [
        group({
          key: "follow:0",
          kind: "follow",
          actors: [person("p4", "Rami"), person("p5", "Dana")],
          count: 2,
          target: { type: "followers", id: "me" },
        }),
      ],
    },
  ],
  nextCursor: null,
  timeZone: "Asia/Amman",
  hasUnread: true,
  moreHistory: false,
};

afterEach(() => vi.unstubAllGlobals());

function show(page: AlertSectionPage) {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(url);
      if (url.startsWith("/api/v1/alerts/sections"))
        return new Response(JSON.stringify(page), { status: 200 });
      return new Response(null, { status: 204 });
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <MemoryRouter>
          <Alerts />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return asked;
}

const READ_ONLY: AlertSectionPage = {
  sections: [{ key: "today", groups: [group({ key: "comment:c1:0", kind: "comment", snippet: "Old one" })] }],
  nextCursor: null,
  timeZone: "UTC",
  hasUnread: false,
  moreHistory: false,
};

describe("Alerts page", () => {
  it("marks all read when the server says there is an unread alert, even one no row shows", async () => {
    // ADR 0061: a late alert with an old time can be outside the list, but the badge counts it.
    const asked = show({ ...READ_ONLY, hasUnread: true });
    await screen.findByText("“Old one”");
    await waitFor(() => expect(asked).toContain("/api/v1/alerts/read"));
  });

  it("does not mark read when the server says nothing is unread", async () => {
    const asked = show(READ_ONLY);
    await screen.findByText("“Old one”");
    await new Promise((r) => setTimeout(r, 50));
    expect(asked).not.toContain("/api/v1/alerts/read");
  });

  it("draws the server's sections and rows as they are, and joins a section split by pages", async () => {
    const asked: { url: string; zone: string | null }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        asked.push({ url, zone: new Headers(init?.headers).get("X-Revo-TZ") });
        if (url.startsWith("/api/v1/alerts/sections"))
          return new Response(JSON.stringify(url.includes("cursor=") ? PAGE_2 : PAGE_1), { status: 200 });
        return new Response(null, { status: 204 });
      }),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <MemoryRouter>
            <Alerts />
          </MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>,
    );
    const like = await screen.findByRole("link", { name: /Sara/ });
    expect(like.textContent).toContain("Omar");
    expect(like.textContent).toContain("3");
    expect(like.getAttribute("href")).toBe("/posts/post-1");
    expect(like.className).toContain("conversation--unread");
    expect(screen.getByText("“Clean build”")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["New", "Today"]);
    // Opening the page marks them read; the app sends its time zone with every request.
    await waitFor(() => expect(asked.some((a) => a.url === "/api/v1/alerts/read")).toBe(true));
    expect(asked[0]!.zone).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /more/i }));
    const follows = await screen.findByRole("link", { name: /Rami/ });
    expect(follows.getAttribute("href")).toBe("/people/me/followers");
    // Page 2 goes on with "Today": still one heading for it.
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["New", "Today"]);
  });

  it("quotes comments with marks that fit their language, each comment its own island", async () => {
    show({
      ...READ_ONLY,
      sections: [
        {
          key: "today",
          groups: [
            group({ key: "comment:c1:0", kind: "comment", snippet: "ما شاء الله، روعة" }),
            group({ key: "comment:c2:0", kind: "comment", snippet: "What wheels are those? 19in" }),
          ],
        },
      ],
    });
    const arabic = await screen.findByText("«ما شاء الله، روعة»");
    expect(arabic.tagName).toBe("BDI");
    expect(arabic.getAttribute("dir")).toBe("rtl");
    const english = screen.getByText("“What wheels are those? 19in”");
    expect(english.tagName).toBe("BDI");
    expect(english.getAttribute("dir")).toBe("ltr");
    // The line itself follows the page, not the comment.
    expect(english.parentElement?.hasAttribute("dir")).toBe(false);
  });

  it("in Arabic, joins names with the Arabic comma and keeps a Latin group name whole", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const page: AlertSectionPage = {
          ...READ_ONLY,
          sections: [
            {
              key: "today",
              groups: [
                group({
                  key: "like:post-1:0",
                  kind: "like",
                  actors: [person("p3", "Dana Farouk"), person("p2", "Yara Mansour")],
                  count: 7,
                  target: { type: "post", id: "post-1" },
                }),
                group({
                  key: "group_invite:g1:0",
                  kind: "group_invite",
                  actors: [person("p4", "Rami Aziz")],
                  group: { id: "g1", name: "GR86 Owners 2024" },
                  target: { type: "group", id: "g1" },
                }),
              ],
            },
          ],
        };
        if (url.startsWith("/api/v1/alerts/sections"))
          return new Response(JSON.stringify(page), { status: 200 });
        return new Response(null, { status: 204 });
      }),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider language="ar">
          <MemoryRouter>
            <Alerts />
          </MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>,
    );
    const like = await screen.findByRole("link", { name: /Dana Farouk/ });
    expect(like.querySelector(".alert-row__text")?.textContent).toMatch(/^Dana Farouk، Yara Mansour /);
    const invite = screen.getByRole("link", { name: /Rami Aziz/ });
    const groupName = [...invite.querySelectorAll("bdi")].find((b) => b.textContent === "GR86 Owners 2024");
    expect(groupName).toBeTruthy();
  });
});
