import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, uniqueEmail } from "./helpers";

describe("author pictures come with posts and comments", () => {
  it("sends avatarUrl (null when there is none), so the app makes no extra request", async () => {
    const client = new Client();
    await client.call("POST", "/auth/sign-up", {
      displayName: "Avatar Test",
      email: uniqueEmail(),
      password: "correct-horse-battery",
    });
    const form = new FormData();
    form.set("body", "New wheels day");
    const created = (await (
      await fetch(`${BASE}/posts`, {
        method: "POST",
        headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
        body: form,
      })
    ).json()) as { id: string };
    const post = (await client.call("GET", `/posts/${created.id}`)).body as {
      author: { avatarUrl: unknown };
    };
    expect(post.author).toHaveProperty("avatarUrl", null);
    const comment = (await client.call("POST", `/posts/${created.id}/comments`, { body: "Looks great" }))
      .body as {
      comment?: { author: { avatarUrl: unknown } };
      author?: { avatarUrl: unknown };
    };
    expect((comment.comment ?? comment).author).toHaveProperty("avatarUrl", null);
  });
});
