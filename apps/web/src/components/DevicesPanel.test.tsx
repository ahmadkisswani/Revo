import type { SignedInDevice } from "@revo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { DevicesPanel } from "./DevicesPanel";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const device = (id: string, name: string, extra: Partial<SignedInDevice> = {}): SignedInDevice => ({
  id,
  name,
  app: false,
  current: false,
  createdAt: "2026-12-01T10:00:00.000Z",
  lastSeenAt: "2026-12-20T10:00:00.000Z",
  ...extra,
});

function show(devices: SignedInDevice[], failDelete: string[] = []) {
  let list = devices;
  const deleted: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        const id = decodeURIComponent(url.split("/").pop()!);
        if (failDelete.includes(id)) return new Response(JSON.stringify({ title: "x" }), { status: 500 });
        deleted.push(id);
        list = list.filter((d) => d.id !== id);
        return new Response(null, { status: 204 });
      }
      return new Response(JSON.stringify({ devices: list }), { status: 200 });
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <I18nProvider>
        <DevicesPanel />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return deleted;
}

describe("Settings › Devices", () => {
  it("lists this browser first, marked, with no sign-out button", async () => {
    show([device("p1", "Pixel 9", { app: true }), device("me", "Chrome on Mac", { current: true })]);
    const rows = await screen.findAllByRole("listitem");
    expect(within(rows[0]!).getByText("Chrome on Mac")).toBeInTheDocument();
    expect(within(rows[0]!).getByText(/This browser/)).toBeInTheDocument();
    expect(within(rows[0]!).queryByRole("button")).not.toBeInTheDocument();
    expect(within(rows[1]!).getByText(/Revo app/)).toBeInTheDocument();
  });

  it("signs out one device after asking", async () => {
    const deleted = show([device("me", "Chrome", { current: true }), device("p1", "Pixel 9", { app: true })]);
    fireEvent.click(await screen.findByRole("button", { name: "Sign out: Pixel 9" }));
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText("Sign out of Pixel 9? It will need to sign in again."),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(deleted).toEqual(["p1"]));
    expect(await screen.findByText("Only this browser is signed in.")).toBeInTheDocument();
  });

  it("signs out all other devices, and says how many failed", async () => {
    const deleted = show(
      [
        device("me", "Chrome", { current: true }),
        device("a", "Safari"),
        device("b", "iPhone", { app: true }),
      ],
      ["b"],
    );
    fireEvent.click(await screen.findByRole("button", { name: "Sign out all other devices" }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Sign out all other devices" }),
    );
    await waitFor(() => expect(deleted).toEqual(["a"]));
    expect(await screen.findByRole("alert")).toHaveTextContent("1 could not be signed out");
  });

  it("says only this browser is signed in, in Arabic too", async () => {
    localStorage.setItem("revo.language", "ar");
    show([device("me", "Chrome", { current: true })]);
    expect(await screen.findByText("هذا المتصفح فقط مسجّل الدخول.")).toBeInTheDocument();
  });
});
