import { describe, expect, it } from "vitest";
import { Client, eventually, uniqueEmail } from "./helpers";

async function person(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  await eventually(async () => (await client.call("GET", "/people/me")).status === 200 || undefined);
  const me = (await client.call("GET", "/people/me")).body as { username: string };
  return { client, id: (res.body as { id: string }).id, username: me.username };
}

type CommentBody = {
  id: string;
  body: string;
  parentId: string | null;
  editedAt: string | null;
  likeCount: number;
  likedByMe: boolean;
  pinned: boolean;
  canEdit: boolean;
  canDelete: boolean;
  replies: CommentBody[];
};

async function newPost(client: Client) {
  return (await client.call("POST", "/posts", { body: `Comment test ${Date.now()}` })).body as { id: string };
}

describe("better comments", () => {
  it("shows replies under their comment, one level deep", async () => {
    const author = await person("Author");
    const friend = await person("Friend");
    const post = await newPost(author.client);
    const top = (await friend.client.call("POST", `/posts/${post.id}/comments`, { body: "Nice!" }))
      .body as CommentBody;
    const reply = (
      await author.client.call("POST", `/posts/${post.id}/comments`, { body: "Thanks", parentId: top.id })
    ).body as CommentBody;
    // A reply to a reply is filed under the same top-level comment.
    await friend.client.call("POST", `/posts/${post.id}/comments`, { body: "Welcome", parentId: reply.id });

    const page = (await author.client.call("GET", `/posts/${post.id}/comments`)).body as {
      canPin: boolean;
      items: CommentBody[];
    };
    expect(page.canPin).toBe(true);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]!.replies.map((r) => r.body)).toEqual(["Thanks", "Welcome"]);
    expect(page.items[0]!.replies.every((r) => r.parentId === top.id)).toBe(true);
    expect((await author.client.call("GET", `/posts/${post.id}`)).body.commentCount).toBe(3);
  });

  it("lets only the writer edit, and marks the comment as edited", async () => {
    const author = await person("Author");
    const friend = await person("Friend");
    const post = await newPost(author.client);
    const comment = (await friend.client.call("POST", `/posts/${post.id}/comments`, { body: "Typo heer" }))
      .body as CommentBody;

    expect(
      (await author.client.call("PATCH", `/posts/${post.id}/comments/${comment.id}`, { body: "x" })).status,
    ).toBe(404);
    const edited = await friend.client.call("PATCH", `/posts/${post.id}/comments/${comment.id}`, {
      body: "Typo here",
    });
    expect(edited.body).toMatchObject({ body: "Typo here", canEdit: true });
    expect(edited.body.editedAt).toBeTruthy();
  });

  it("counts comment likes once per person", async () => {
    const author = await person("Author");
    const friend = await person("Friend");
    const post = await newPost(author.client);
    const comment = (await author.client.call("POST", `/posts/${post.id}/comments`, { body: "Good one" }))
      .body as CommentBody;

    await friend.client.call("PUT", `/posts/${post.id}/comments/${comment.id}/like`);
    const twice = await friend.client.call("PUT", `/posts/${post.id}/comments/${comment.id}/like`);
    expect(twice.body).toEqual({ likeCount: 1, likedByMe: true });

    const seen = (await friend.client.call("GET", `/posts/${post.id}/comments`)).body.items[0] as CommentBody;
    expect(seen).toMatchObject({ likeCount: 1, likedByMe: true });
    expect(
      (await friend.client.call("DELETE", `/posts/${post.id}/comments/${comment.id}/like`)).body.likeCount,
    ).toBe(0);
  });

  it("lets the post's author pin one comment to the top", async () => {
    const author = await person("Author");
    const friend = await person("Friend");
    const post = await newPost(author.client);
    await friend.client.call("POST", `/posts/${post.id}/comments`, { body: "First" });
    const best = (await friend.client.call("POST", `/posts/${post.id}/comments`, { body: "Best answer" }))
      .body as CommentBody;

    expect((await friend.client.call("PUT", `/posts/${post.id}/pin`, { commentId: best.id })).status).toBe(
      404,
    );
    expect((await author.client.call("PUT", `/posts/${post.id}/pin`, { commentId: best.id })).status).toBe(
      204,
    );

    const items = (await friend.client.call("GET", `/posts/${post.id}/comments`)).body.items as CommentBody[];
    expect(items.map((c) => [c.body, c.pinned])).toEqual([
      ["Best answer", true],
      ["First", false],
    ]);

    await author.client.call("PUT", `/posts/${post.id}/pin`, { commentId: null });
    const after = (await friend.client.call("GET", `/posts/${post.id}/comments`)).body.items as CommentBody[];
    expect(after[0]!.body).toBe("First");
  });

  it("deletes a comment with its replies", async () => {
    const author = await person("Author");
    const friend = await person("Friend");
    const post = await newPost(author.client);
    const top = (await friend.client.call("POST", `/posts/${post.id}/comments`, { body: "Rude" }))
      .body as CommentBody;
    await friend.client.call("POST", `/posts/${post.id}/comments`, { body: "More rude", parentId: top.id });

    // The post's author removes an unwanted comment.
    expect((await author.client.call("DELETE", `/posts/${post.id}/comments/${top.id}`)).status).toBe(204);
    expect((await author.client.call("GET", `/posts/${post.id}/comments`)).body.items).toEqual([]);
    expect((await author.client.call("GET", `/posts/${post.id}`)).body.commentCount).toBe(0);
  });

  it("alerts people about replies and @mentions", async () => {
    const author = await person("Author");
    const friend = await person("Friend");
    const mentioned = await person("Mentioned");
    const post = await newPost(author.client);

    const found = (await friend.client.call("GET", `/people/search?q=${mentioned.username.slice(0, 6)}`))
      .body as {
      id: string;
    }[];
    expect(found.map((p) => p.id)).toContain(mentioned.id);

    const top = (await author.client.call("POST", `/posts/${post.id}/comments`, { body: "Any tips?" }))
      .body as CommentBody;
    await friend.client.call("POST", `/posts/${post.id}/comments`, {
      body: `@${mentioned.username} knows this`,
      parentId: top.id,
      mentions: [mentioned.id],
    });

    const kinds = async (client: Client) =>
      eventually(async () => {
        const items = (await client.call("GET", "/alerts")).body.items as { kind: string }[];
        return items.length > 0 ? items.map((a) => a.kind) : undefined;
      });
    // The author wrote the comment being answered, and it is their post: one alert, a reply.
    expect(await kinds(author.client)).toEqual(["reply"]);
    expect(await kinds(mentioned.client)).toEqual(["mention"]);
  });

  it("a mention never reaches someone who blocked the writer (or whom the writer blocked)", async () => {
    const author = await person("Author");
    const writer = await person("Writer");
    const blocker = await person("Blocker");
    const blockedOne = await person("Blocked One");
    expect((await blocker.client.call("PUT", `/people/id/${writer.id}/block`)).status).toBe(200);
    expect((await writer.client.call("PUT", `/people/id/${blockedOne.id}/block`)).status).toBe(200);
    // Blocks reach the posts module by event: wait until each one's posts look gone to the writer.
    for (const other of [blocker, blockedOne]) {
      const theirs = await newPost(other.client);
      await eventually(async () =>
        (await writer.client.call("GET", `/posts/${theirs.id}`)).status === 404 ? true : undefined,
      );
    }
    const post = await newPost(author.client);

    const comment = await writer.client.call("POST", `/posts/${post.id}/comments`, {
      body: "Look at this",
      mentions: [blocker.id, blockedOne.id],
    });
    expect(comment.status).toBe(201);

    // The author's alert comes from the same comment, so once it is there the others' would be too.
    const items = async (client: Client) =>
      ((await client.call("GET", "/alerts")).body.items as { kind: string }[]).map((a) => a.kind);
    await eventually(async () => ((await items(author.client)).length > 0 ? true : undefined));
    expect(await items(author.client)).toEqual(["comment"]);
    expect(await items(blocker.client)).toEqual([]);
    expect(await items(blockedOne.client)).toEqual([]);
  });
});
