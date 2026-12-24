import type { ExplorePage } from "@revo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { Explore } from "./Explore";

const page = (count: number, nextCursor: string | null = null): ExplorePage => ({
  topics: [
    { id: "all", label: { en: "All", ar: "الكل" } },
    { id: "drift", label: { en: "Drift", ar: "تفحيط" } },
  ],
  items: Array.from({ length: count }, (_, i) => ({
    postId: `post-${i}`,
    photoUrl: `/api/v1/photos/ph-${i}`,
    photoCount: 1,
    likeCount: 0,
  })),
  nextCursor,
});

function draw(body: ExplorePage) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.startsWith("/api/v1/posts/explore/topics")
        ? new Response(JSON.stringify({ topics: body.topics }), { status: 200 })
        : new Response(JSON.stringify(body), { status: 200 }),
    ),
  );
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <MemoryRouter>
          <Explore
            breaks={[
              { key: "tags", after: 12, node: <p>Trending row</p> },
              { key: "people", after: 24, node: <p>People row</p> },
            ]}
          />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
  return container;
}

/** The grid's rows in order: "photo" or the break's text. */
const cells = (container: HTMLElement) =>
  [...container.querySelectorAll(".explore__grid > li")].map((li) =>
    li.classList.contains("explore__break") ? li.textContent : "photo",
  );

afterEach(() => vi.unstubAllGlobals());

describe("Explore", () => {
  it("puts the chips and photos first, and a break row after 12 photos", async () => {
    const container = draw(page(14, "more"));
    await screen.findAllByRole("link", { name: /Open post/ });
    expect(screen.getByRole("button", { name: "Drift" })).toBeTruthy();
    const order = cells(container);
    expect(order.indexOf("Trending row")).toBe(12);
    expect(order.filter((c) => c === "photo")).toHaveLength(14);
    // There are more pages, so the later row waits for its place.
    expect(order).not.toContain("People row");
  });

  it("shows every break after the grid when there are only a few photos", async () => {
    const container = draw(page(5));
    await screen.findAllByRole("link", { name: /Open post/ });
    expect(cells(container)).toEqual([
      "photo",
      "photo",
      "photo",
      "photo",
      "photo",
      "Trending row",
      "People row",
    ]);
  });

  it("still shows the breaks when the grid is empty", async () => {
    draw(page(0));
    expect(await screen.findByText("Trending row")).toBeTruthy();
    expect(screen.getByText("People row")).toBeTruthy();
  });
});
