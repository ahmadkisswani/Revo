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
  return { client, id: (res.body as { id: string }).id };
}

type AlertBody = {
  kind: string;
  actor: { id: string; name: string };
  postId: string | null;
  snippet: string | null;
  read: boolean;
};

async function alertsOf(client: Client, count: number) {
  return eventually(async () => {
    const items = (await client.call("GET", "/alerts")).body.items as AlertBody[];
    return items.length >= count ? items : undefined;
  });
}

describe("alerts", () => {
  it("tells the author about a like and a comment, and a person about a new follower", async () => {
    const author = await person("Author");
    const fan = await person("Fan");
    const post = (await author.client.call("POST", "/posts", { body: "Fresh wheels" })).body as {
      id: string;
    };

    await fan.client.call("PUT", `/posts/${post.id}/like`);
    await fan.client.call("POST", `/posts/${post.id}/comments`, { body: "Those look great on it" });
    await fan.client.call("PUT", `/people/id/${author.id}/follow`);

    const items = await alertsOf(author.client, 3);
    expect(items.map((a) => a.kind).sort()).toEqual(["comment", "follow", "like"]);
    expect(items.find((a) => a.kind === "comment")).toMatchObject({
      actor: { id: fan.id, name: "Fan" },
      postId: post.id,
      snippet: "Those look great on it",
      read: false,
    });
    expect(items.find((a) => a.kind === "follow")?.actor.name).toBe("Fan");
    expect((await author.client.call("GET", "/alerts/unread")).body.count).toBe(3);

    await author.client.call("POST", "/alerts/read");
    expect((await author.client.call("GET", "/alerts/unread")).body.count).toBe(0);
    expect(
      ((await author.client.call("GET", "/alerts")).body.items as AlertBody[]).every((a) => a.read),
    ).toBe(true);
  });

  it("makes one alert per like, however often someone taps", async () => {
    const author = await person("Author");
    const fan = await person("Fan");
    const post = (await author.client.call("POST", "/posts", { body: "Tap test" })).body as { id: string };

    for (const method of ["PUT", "DELETE", "PUT", "PUT"] as const)
      await fan.client.call(method, `/posts/${post.id}/like`);
    await alertsOf(author.client, 1);
    // Give any extra events time to arrive, then check there is still one.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const likes = ((await author.client.call("GET", "/alerts")).body.items as AlertBody[]).filter(
      (a) => a.kind === "like",
    );
    expect(likes).toHaveLength(1);
  });

  it("does not alert people about their own likes and comments", async () => {
    const me = await person("Solo");
    const other = await person("Other");
    const post = (await me.client.call("POST", "/posts", { body: "Own post" })).body as { id: string };
    await me.client.call("PUT", `/posts/${post.id}/like`);
    await me.client.call("POST", `/posts/${post.id}/comments`, { body: "Talking to myself" });
    // A real alert as a marker that events have been processed.
    await other.client.call("PUT", `/people/id/${me.id}/follow`);

    const items = await alertsOf(me.client, 1);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(((await me.client.call("GET", "/alerts")).body.items as AlertBody[]).map((a) => a.kind)).toEqual([
      "follow",
    ]);
    expect(items[0]?.actor.name).toBe("Other");
  });

  it("keeps alerts private", async () => {
    expect((await new Client().call("GET", "/alerts")).status).toBe(401);
    expect((await new Client().call("GET", "/alerts/sections")).status).toBe(401);
  });

  it("sends the list in sections with likes on one post folded, in the app's time zone", async () => {
    const author = await person("Author");
    const post = (await author.client.call("POST", "/posts", { body: "Group me" })).body as { id: string };
    const fans = [];
    for (const name of ["Fan A", "Fan B", "Fan C"]) {
      const fan = await person(name);
      fans.push(fan);
      await fan.client.call("PUT", `/posts/${post.id}/like`);
      await alertsOf(author.client, fans.length);
    }

    const res = await author.client.call("GET", "/alerts/sections", undefined, { "X-Revo-TZ": "Asia/Amman" });
    expect(res.status).toBe(200);
    expect(res.body.timeZone).toBe("Asia/Amman");
    expect(res.body.nextCursor).toBeNull();
    expect(res.body.sections).toHaveLength(1);
    expect(res.body.sections[0]).toMatchObject({
      key: "new",
      groups: [
        { kind: "like", count: 3, postId: post.id, unread: true, target: { type: "post", id: post.id } },
      ],
    });
    const actors = res.body.sections[0].groups[0].actors as { name: string; avatarUrl: string | null }[];
    expect(actors.map((a) => a.name)).toEqual(["Fan C", "Fan B", "Fan A"]);
    expect(actors.every((a) => "avatarUrl" in a)).toBe(true);

    // Older apps still get the flat list.
    expect(((await author.client.call("GET", "/alerts")).body.items as AlertBody[]).length).toBe(3);

    // After reading, a fresh list puts the row under today.
    await author.client.call("POST", "/alerts/read");
    const read = await author.client.call("GET", "/alerts/sections", undefined, {
      "X-Revo-TZ": "Asia/Amman",
    });
    expect(read.body.sections.map((s: { key: string }) => s.key)).toEqual(["today"]);
    expect(read.body.sections[0].groups[0].unread).toBe(false);
  });

  it("counts days in UTC when the app sends no time zone or an unknown one", async () => {
    const me = await person("Zoneless");
    for (const zone of [undefined, "Mars/Olympus", "../../etc", "x".repeat(200)]) {
      const res = await me.client.call(
        "GET",
        "/alerts/sections",
        undefined,
        zone ? { "X-Revo-TZ": zone } : {},
      );
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        sections: [],
        nextCursor: null,
        timeZone: "UTC",
        hasUnread: false,
        moreHistory: false,
      });
    }
  });
});
