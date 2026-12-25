import type { Inbox as InboxData } from "@revo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { Inbox } from "./Inbox";

const person = (id: string, name: string) => ({ id, name, avatarUrl: null });

/** What GET /api/v1/inbox sends: already merged, newest first, unread counted (ADR 0054). */
const INBOX: InboxData = {
  items: [
    {
      type: "market",
      at: "2026-12-24T10:00:00.000Z",
      unread: true,
      conversation: {
        id: "m1",
        listingId: "l1",
        listingTitle: "BBS rims",
        with: person("p2", "Laith"),
        myRole: "buyer",
        lastMessage: { body: "Yes, still here", fromMe: false, at: "2026-12-24T10:00:00.000Z" },
        unread: true,
      },
    },
    {
      type: "chat",
      at: "2026-12-24T09:00:00.000Z",
      unread: false,
      chat: {
        id: "c1",
        with: person("p1", "Sara"),
        status: "open",
        needsAnswer: false,
        lastAt: "2026-12-24T09:00:00.000Z",
        preview: "See you at the meet",
        lastFromMe: true,
        unread: false,
      },
    },
  ],
  unreadCount: 1,
  requests: {
    count: 3,
    preview: [
      {
        id: "r1",
        with: person("p3", "Omar"),
        status: "request",
        needsAnswer: true,
        lastAt: "2026-12-24T08:00:00.000Z",
        preview: "Hi",
        unread: true,
      },
    ],
  },
};

afterEach(() => vi.unstubAllGlobals());

describe("Inbox page", () => {
  it("draws the server's list as it is: order, unread number and requests count", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        const body = url === "/api/v1/inbox" ? INBOX : { notes: [] };
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <MemoryRouter>
            <Inbox />
          </MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>,
    );
    const list = await screen.findAllByRole("link", { name: /Laith|Sara/ });
    expect(list.map((row) => (row.textContent?.includes("Laith") ? "market" : "chat"))).toEqual([
      "market",
      "chat",
    ]);
    expect(within(screen.getByRole("heading", { level: 1 })).getByText("1")).toBeTruthy();
    expect(screen.getByText(/3/, { selector: ".requests-row .conversation__last" })).toBeTruthy();
    // The page asks for no other chat lists: the server merged them.
    expect(asked.some((u) => u.startsWith("/api/v1/chats") || u.startsWith("/api/v1/market"))).toBe(false);

    // The search box filters what is on screen.
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "rims" } });
    await waitFor(() => expect(screen.queryByText("Sara")).toBeNull());
    expect(screen.getByText("Laith")).toBeTruthy();
  });

  it("in Arabic, keeps “أنت:” in front and the English message whole", async () => {
    const mixed: InboxData = {
      ...INBOX,
      items: [
        {
          ...INBOX.items[0]!,
          type: "market",
          conversation: {
            ...(INBOX.items[0] as Extract<InboxData["items"][number], { type: "market" }>).conversation,
            listingTitle: "\u20681998 Toyota Supra\u2069",
            lastMessage: { body: "Is the price negotiable?", fromMe: true, at: "2026-12-24T10:00:00.000Z" },
          },
        },
        {
          ...INBOX.items[1]!,
          type: "chat",
          chat: {
            ...(INBOX.items[1] as Extract<InboxData["items"][number], { type: "chat" }>).chat,
            preview: "Looks amazing 🔥 see you there 2pm",
          },
        },
      ],
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const body = url === "/api/v1/inbox" ? mixed : { notes: [] };
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider language="ar">
          <MemoryRouter>
            <Inbox />
          </MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>,
    );
    await screen.findAllByRole("link", { name: /Laith|Sara/ });
    const lines = [...container.querySelectorAll(".conversations .conversation__last")];
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      // The line follows the page (right to left); dir="auto" would make it a Latin line,
      // and "أنت:" would end up after the message: "?Is the price negotiable :أنت".
      expect(line.hasAttribute("dir")).toBe(false);
      expect(line.firstChild?.textContent).toBe("أنت: ");
    }
    // The message is its own island, so "?" stays at its end and the words keep their order.
    expect(lines[0]!.querySelector("bdi")?.textContent).toBe("Is the price negotiable?");
    expect(lines[1]!.querySelector("bdi")?.textContent).toBe("Looks amazing 🔥 see you there 2pm");
    // The listing title is its own island too: "1998 Toyota Supra", not "Toyota Supra 1998".
    const listing = container.querySelector(".conversation__listing")!;
    expect(listing.hasAttribute("dir")).toBe(false);
    expect(listing.querySelector("bdi")?.textContent).toBe("\u20681998 Toyota Supra\u2069");
  });
});
