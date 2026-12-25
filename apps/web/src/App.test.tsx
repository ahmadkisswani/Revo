import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { I18nProvider } from "./i18n";

/** Shared links for visitors and the way back after signing in (ADR 0073). */
const POST = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "post",
  author: { id: "a1", username: "lina_gr86", displayName: "Lina", avatarUrl: null },
  body: "Sunday run to the Dead Sea",
  photoUrls: [],
  car: null,
  likeCount: 3,
  commentCount: 1,
  createdAt: new Date().toISOString(),
};
const USER = {
  id: "u1",
  email: "sami@example.com",
  username: "sami",
  displayName: "Sami",
  emailVerified: true,
  suspendedUntil: null,
};

function Where() {
  const { pathname } = useLocation();
  return <output data-testid="where">{pathname}</output>;
}

function renderAt(path: string) {
  return render(
    <I18nProvider language="en">
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[path]}>
          <App />
          <Where />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nProvider>,
  );
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const gone = () =>
  json({ type: "x", title: "Not found", status: 404, code: "not_found", detail: "Not available" }, 404);

/** A fake server. `signedIn` flips when the sign-in form is sent. */
function fakeServer() {
  let signedIn = false;
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/auth/config")) return json({ google: null });
    if (url.endsWith("/auth/session"))
      return signedIn ? json(USER) : json({ status: 401, code: "unauthenticated" }, 401);
    if (url.endsWith("/auth/sign-in") && init?.method === "POST") {
      signedIn = true;
      return json(USER);
    }
    if (url.endsWith(`/public/posts/${POST.id}`)) return json(POST);
    return gone();
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("shared links for people who are not signed in", () => {
  it("shows a shared post read-only, with Join and Sign in that come back to it", async () => {
    vi.stubGlobal("fetch", fakeServer());
    renderAt(`/posts/${POST.id}`);
    expect(await screen.findByText("Sunday run to the Dead Sea")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Lina" })).toBeInTheDocument();
    expect(screen.getByText("3 likes")).toBeInTheDocument();
    const next = `?next=${encodeURIComponent(`/posts/${POST.id}`)}`;
    expect(screen.getByRole("link", { name: "Join Revo" })).toHaveAttribute("href", `/sign-up${next}`);
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", `/sign-in${next}`);
    expect(screen.queryByRole("button", { name: /like/i })).toBeNull();
  });

  it("shows one 'not available' page when the link can't be opened", async () => {
    vi.stubGlobal("fetch", fakeServer());
    renderAt("/people/someone");
    expect(await screen.findByRole("heading", { name: "This isn't available" })).toBeInTheDocument();
  });

  it("still sends other app pages to the welcome page", async () => {
    vi.stubGlobal("fetch", fakeServer());
    renderAt("/settings");
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(/^\/$/));
  });

  it("goes back to the shared page after signing in", async () => {
    vi.stubGlobal("fetch", fakeServer());
    renderAt(`/sign-in?next=${encodeURIComponent(`/posts/${POST.id}`)}`);
    await userEvent.type(await screen.findByLabelText("Email"), "sami@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(`/posts/${POST.id}`));
    await waitFor(() => expect(sessionStorage.getItem("revo.returnTo")).toBeNull());
  });

  it("never follows a 'next' that leaves Revo", async () => {
    vi.stubGlobal("fetch", fakeServer());
    renderAt(`/sign-in?next=${encodeURIComponent("https://evil.example/posts/1")}`);
    await userEvent.type(await screen.findByLabelText("Email"), "sami@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "correct-horse-battery");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/home"));
  });
});
