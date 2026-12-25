import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { SignUp } from "./SignUp";

function renderSignUp(language: "en" | "ar" = "en") {
  return render(
    <I18nProvider language={language}>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <SignUp />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

/** A fake server: sign-in settings without Google, and `onOther` for every other request. */
function fakeServer(onOther: (url: string) => Response = () => new Response(null, { status: 500 })) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/auth/config")) return new Response(JSON.stringify({ google: null }));
    return onOther(url);
  });
}

describe("SignUp", () => {
  it("explains what to fix without calling the server", async () => {
    const fetchSpy = fakeServer();
    vi.stubGlobal("fetch", fetchSpy);
    renderSignUp();

    await userEvent.type(screen.getByLabelText("Email"), "not-an-email");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));

    expect(screen.getByText("Enter your name")).toBeInTheDocument();
    expect(screen.getByText("Enter a valid email address")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(fetchSpy.mock.calls.some(([url]) => String(url).includes("/auth/sign-up"))).toBe(false);
  });

  it("shows the server's message next to the right field", async () => {
    vi.stubGlobal(
      "fetch",
      fakeServer(
        () =>
          new Response(
            JSON.stringify({
              type: "x",
              title: "Already exists",
              status: 409,
              code: "conflict",
              detail: "An account with this email already exists",
              fields: { email: "email.taken" },
            }),
            { status: 409, headers: { "Content-Type": "application/problem+json" } },
          ),
      ),
    );
    renderSignUp();

    await userEvent.type(screen.getByLabelText("Your name"), "Lina");
    await userEvent.type(screen.getByLabelText("Email"), "lina@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByText("This email already has an account. Try signing in.")).toBeInTheDocument();
  });

  it("lets people see the password they typed", async () => {
    vi.stubGlobal("fetch", fakeServer());
    renderSignUp();
    const password = screen.getByLabelText("Password");

    await userEvent.click(screen.getByRole("button", { name: "Show password" }));

    expect(password).toHaveAttribute("type", "text");
  });

  it("speaks Arabic and lays the page out right to left", async () => {
    vi.stubGlobal("fetch", fakeServer());
    renderSignUp("ar");

    // Arabic is its own file, so it shows a moment after the first render.
    await userEvent.click(await screen.findByRole("button", { name: "أنشئ الحساب" }));

    expect(screen.getByText("اكتب اسمك")).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute("dir", "rtl");
    expect(document.documentElement).toHaveAttribute("lang", "ar");
  });

  it("asks about shared links in plain words, unticked, and sends the choice (ADR 0073)", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/auth/config")) return new Response(JSON.stringify({ google: null }));
        if (url.endsWith("/auth/sign-up")) bodies.push(JSON.parse(String(init?.body)));
        return new Response(null, { status: 500 });
      }),
    );
    renderSignUp();
    const consent = screen.getByRole("checkbox", {
      name: /people without Revo open the posts and listings I share/,
    });
    // Not ticked for them: consent is a clear yes (GDPR / Jordan PDPL).
    expect(consent).not.toBeChecked();

    await userEvent.type(screen.getByLabelText("Your name"), "Lina");
    await userEvent.type(screen.getByLabelText("Email"), "lina@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => expect(bodies).toEqual([expect.objectContaining({ publicLinks: false })]));
  });
});
