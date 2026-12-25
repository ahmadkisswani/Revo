import type { Car } from "@revo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { CarPage } from "../pages/CarPage";
import { CarCard, carTitle } from "./CarCard";

const FSI = "\u2068";
const PDI = "\u2069";

const car: Car = {
  id: "car-1",
  ownerId: "p1",
  make: "Toyota",
  model: "GR86",
  year: 2022,
  nickname: "الوحش",
  photoUrl: null,
  createdAt: "2026-12-01T00:00:00.000Z",
};

afterEach(() => vi.unstubAllGlobals());

describe("car names in Arabic pages", () => {
  it("is one isolated name, also in plain text like a <select> option", () => {
    expect(carTitle(car)).toBe(`${FSI}2022 Toyota GR86${PDI}`);
  });

  it("CarCard lines follow the page direction and isolate the user's text", async () => {
    render(
      <I18nProvider language="ar">
        <MemoryRouter>
          <CarCard car={car} />
        </MemoryRouter>
      </I18nProvider>,
    );
    // The Arabic words load first, then the card shows.
    const card = await screen.findByRole("link");
    const title = card.querySelector(".car-card__title")!;
    const nickname = card.querySelector(".car-card__nickname")!;
    // dir="auto" on the line would turn a Latin name into a left-aligned line on an Arabic page.
    expect(title.hasAttribute("dir")).toBe(false);
    expect(nickname.hasAttribute("dir")).toBe(false);
    expect(title.textContent).toBe(`${FSI}2022 Toyota GR86${PDI}`);
    expect(nickname.querySelector("bdi")?.textContent).toBe("الوحش");
  });

  it("the car page heading uses the same name and the page's alignment", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ ...car, mine: false }), { status: 200 })),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider language="ar">
          <MemoryRouter initialEntries={["/cars/car-1"]}>
            <Routes>
              <Route path="/cars/:id" element={<CarPage />} />
            </Routes>
          </MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>,
    );
    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading.hasAttribute("dir")).toBe(false);
    expect(heading.textContent).toBe(`${FSI}2022 Toyota GR86${PDI}`);
  });
});
