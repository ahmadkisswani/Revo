import type { ExplorePage } from "@revo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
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

/** Draws Explore; `grid` is the posts answer: a page, a failure status, or "never" (still loading). */
function draw(body: ExplorePage, grid: "ok" | number | "never" = "ok") {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.startsWith("/api/v1/posts/explore/topics"))
        return new Response(JSON.stringify({ topics: body.topics }), { status: 200 });
      if (grid === "never") return new Promise<Response>(() => undefined);
      if (typeof grid === "number")
        return new Response(JSON.stringify({ error: { code: "internal" } }), { status: grid });
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  const { container } = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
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

  it("still shows the breaks when Explore fails", async () => {
    const container = draw(page(0), 500);
    expect(await screen.findByText("Trending row")).toBeTruthy();
    expect(screen.getByText("People row")).toBeTruthy();
    // The error notice shows, and the rows still sit under it.
    await waitFor(() => expect(container.querySelector(".notice")).toBeTruthy());
    expect(screen.getByText("Trending row")).toBeTruthy();
  });

  it("shows the breaks under the loading grid while Explore loads", async () => {
    const container = draw(page(0), "never");
    expect(await screen.findByText("Trending row")).toBeTruthy();
    expect(screen.getByText("People row")).toBeTruthy();
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
  });
});
