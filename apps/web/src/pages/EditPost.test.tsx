import type { Post } from "@revo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { EditPost } from "./EditPost";

const post: Post = {
  id: "p1",
  kind: "post",
  author: { id: "a1", name: "Sam" },
  body: "Old words",
  photoUrls: [],
  car: null,
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  savedByMe: false,
  createdAt: "2026-12-30T10:00:00.000Z",
  editedAt: null,
  mine: true,
  canEdit: true,
  canDelete: true,
} as Post;

function renderEdit(language: "en" | "ar" = "en") {
  return render(
    <I18nProvider language={language}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={["/posts/p1/edit"]}>
          <Routes>
            <Route path="/posts/:id/edit" element={<EditPost />} />
            <Route path="/posts/:id" element={<p>post page</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </I18nProvider>,
  );
}

/** A fake server: GET returns `current`, PATCH answers with `onPatch`. */
function fakeServer(current: Post, onPatch: (body: unknown) => Response) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "PATCH") return onPatch(JSON.parse(String(init.body)));
    if (String(input).endsWith("/posts/p1")) return new Response(JSON.stringify(current));
    return new Response(null, { status: 404 });
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("EditPost", () => {
  it("sends the new words and goes back to the post", async () => {
    const fetchSpy = fakeServer(post, (body) =>
      Response.json({ ...post, ...(body as object), editedAt: "2026-12-31T10:00:00.000Z" }),
    );
    vi.stubGlobal("fetch", fetchSpy);
    renderEdit();

    const text = await screen.findByLabelText("What's new with your car?");
    expect(text).toHaveValue("Old words");
    expect(screen.getByRole("heading", { name: "Edit post" })).toBeInTheDocument();
    await userEvent.clear(text);
    await userEvent.type(text, "New words");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("post page")).toBeInTheDocument();
    const patch = fetchSpy.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(String(patch?.[0])).toContain("/api/v1/posts/p1");
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ body: "New words" });
  });

  it("shows the server's caring answer for self-harm, like a new post", async () => {
    vi.stubGlobal(
      "fetch",
      fakeServer(post, () =>
        Response.json(
          {
            type: "about:blank",
            title: "Blocked",
            status: 422,
            code: "content_blocked",
            fields: { action: "blocked", reason: "self-harm" },
          },
          { status: 422 },
        ),
      ),
    );
    renderEdit();

    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("you are not alone");
  });

  it("sends someone else's post to the post page instead of the form (Arabic)", async () => {
    vi.stubGlobal(
      "fetch",
      fakeServer({ ...post, mine: false, canEdit: false }, () => new Response(null, { status: 500 })),
    );
    renderEdit("ar");

    expect(await screen.findByText("post page")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("says the post is gone when it was deleted while editing", async () => {
    vi.stubGlobal(
      "fetch",
      fakeServer(post, () =>
        Response.json({ status: 404, code: "not_found", title: "Not found" }, { status: 404 }),
      ),
    );
    renderEdit();

    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/not here any more/i);
  });
});
