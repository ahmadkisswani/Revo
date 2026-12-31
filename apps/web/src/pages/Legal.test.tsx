import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { ar } from "../i18n/ar";
import { en } from "../i18n/en";
import { LEGAL, blocks } from "../lib/legal";
import { Legal } from "./Legal";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const CONFIG = {
  companyName: "Revo Test Co",
  contactEmail: "hello@revo.example",
  publicOrigin: "https://revo.example",
  apiOrigin: "https://api.revo.example",
};

function show(kind: "privacy" | "terms" | "help", language: "en" | "ar" = "en") {
  localStorage.setItem("revo.language", language);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === "/api/v1/config"
        ? new Response(JSON.stringify(CONFIG), { status: 200 })
        : new Response(JSON.stringify({ title: "unauthenticated" }), { status: 401 }),
    ),
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nProvider>
        <MemoryRouter>
          <Legal kind={kind} />
        </MemoryRouter>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe("Privacy, Terms and Help pages", () => {
  it("shows every privacy section, with the company and email from /config", async () => {
    show("privacy");
    expect(screen.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeInTheDocument();
    for (const id of LEGAL.privacy.sections) {
      expect(screen.getByRole("heading", { name: en[`${id}.title` as keyof typeof en] })).toBeInTheDocument();
    }
    const mail = await screen.findByRole("link", { name: CONFIG.contactEmail });
    expect(mail).toHaveAttribute("href", `mailto:${CONFIG.contactEmail}`);
    expect(screen.getAllByText(CONFIG.companyName).length).toBeGreaterThan(0);
    expect(screen.getByText(/Effective date/)).toBeInTheDocument();
    expect(screen.getByText(/never sell your data/)).toBeInTheDocument();
  });

  it("has terms and help, the help page without an effective date", async () => {
    show("terms");
    expect(screen.getByRole("heading", { level: 1, name: "Terms of Use" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: CONFIG.contactEmail })).toBeInTheDocument();
  });

  it("shows the help page in Arabic", async () => {
    show("help", "ar");
    expect(await screen.findByRole("heading", { level: 1, name: ar["help.title"] })).toBeInTheDocument();
    expect(screen.queryByText(/تاريخ السريان/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: ar["help.install.title"] })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: CONFIG.contactEmail })).toBeInTheDocument();
  });

  it("shows a neutral mark, not another environment's values, until /config answers", () => {
    localStorage.setItem("revo.language", "en");
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => undefined)),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <MemoryRouter>
            <Legal kind="privacy" />
          </MemoryRouter>
        </I18nProvider>
      </QueryClientProvider>,
    );
    expect(screen.queryByRole("link", { name: /@/ })).not.toBeInTheDocument();
    expect(document.querySelectorAll(".legal__pending").length).toBeGreaterThan(0);
  });

  it("writes no email or domain into the texts: they come from the server", () => {
    for (const dictionary of [en, ar]) {
      for (const [key, text] of Object.entries(dictionary)) {
        if (!/^(privacy|terms|help|legal)\./.test(key)) continue;
        expect(text, key).not.toMatch(/@[\w-]+\.|https?:\/\//);
      }
    }
  });

  it("turns lines that start with a dot into one list", () => {
    expect(blocks("Intro\n• one\n• two\nAfter")).toEqual([
      { kind: "p", text: "Intro" },
      { kind: "ul", items: ["one", "two"] },
      { kind: "p", text: "After" },
    ]);
  });
});
