import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, DEV_CODE, eventually, uniqueEmail } from "./helpers";

/**
 * Shared links for people who are not signed in (ADR 0073). Every rule Ahmad approved, and the
 * research rules (consent, noindex, same "not available" answer, nothing private in link previews).
 */
const PASSWORD = "correct-horse-battery";
const SITE = BASE.replace(/\/api\/v1$/, "");
const visitor = new Client(false);

async function person(name: string, opts: { email?: string; publicLinks?: boolean } = {}) {
  const client = new Client();
  const email = opts.email ?? uniqueEmail();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email,
    password: PASSWORD,
    ...(opts.publicLinks === undefined ? {} : { publicLinks: opts.publicLinks }),
  });
  if (res.status !== 201) await client.call("POST", "/auth/sign-in", { email, password: PASSWORD });
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  const me = await client.call("GET", "/auth/session");
  return { client, id: me.body.id as string, username: me.body.username as string, email };
}

/** Someone who said yes to public links in Settings. */
async function sharer(name: string) {
  const who = await person(name);
  expect((await who.client.call("PUT", "/people/me/public-links", { allowed: true })).status).toBe(200);
  return who;
}

const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (char) => char.charCodeAt(0),
);

async function post(client: Client, body: string, groupId?: string, photo = false) {
  const form = new FormData();
  form.set("body", body);
  if (groupId) form.set("groupId", groupId);
  if (photo) form.append("photos", new Blob([PNG], { type: "image/png" }), "p.png");
  const res = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
    body: form,
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

const open = (path: string, client: Client = visitor) => client.call("GET", `/public${path}`);
/** The "not available" answer without its request id: it must be the same in every case. */
const notAvailable = (res: { status: number; body: Record<string, unknown> }) => {
  const { requestId: _id, ...rest } = res.body;
  return { status: res.status, ...rest };
};

describe("public links: the setting and consent", () => {
  it("is off for an account that was never asked, and records the answer with a time and version", async () => {
    const me = await person("Never Asked");
    const before = await me.client.call("GET", "/people/me/public-links");
    expect(before.body).toMatchObject({ allowed: false, asked: false, decidedAt: null, askNow: true });
    const postId = await post(me.client, "Not public yet");
    expect((await open(`/posts/${postId}`)).status).toBe(404);

    const yes = await me.client.call("PUT", "/people/me/public-links", { allowed: true });
    expect(yes.body).toMatchObject({ allowed: true, asked: true, version: 1, askNow: false });
    expect(Date.parse(yes.body.decidedAt)).toBeGreaterThan(Date.now() - 60_000);
    expect((await open(`/posts/${postId}`)).status).toBe(200);

    // Turning it off works at once.
    await me.client.call("PUT", "/people/me/public-links", { allowed: false });
    expect((await open(`/posts/${postId}`)).status).toBe(404);
    expect((await me.client.call("GET", "/people/me/public-links")).body).toMatchObject({
      allowed: false,
      asked: true,
    });
  });

  it("takes the choice made at sign-up", async () => {
    const yes = await person("Said Yes", { publicLinks: true });
    const no = await person("Said No", { publicLinks: false });
    const yesSetting = await eventually(async () => {
      const res = await yes.client.call("GET", "/people/me/public-links");
      return res.body.asked ? res.body : undefined;
    });
    expect(yesSetting).toMatchObject({ allowed: true, asked: true, version: 1 });
    const noSetting = await eventually(async () => {
      const res = await no.client.call("GET", "/people/me/public-links");
      return res.body.asked ? res.body : undefined;
    });
    expect(noSetting).toMatchObject({ allowed: false, asked: true });
  });

  it("needs a signed-in person to read or change it", async () => {
    expect((await visitor.call("GET", "/people/me/public-links")).status).toBe(401);
    expect((await visitor.call("PUT", "/people/me/public-links", { allowed: true })).status).toBe(401);
  });
});

describe("public links: what a visitor sees", () => {
  it("shows a post read-only in a small safe shape, not to search engines, briefly cached", async () => {
    const me = await sharer("Public Poster");
    await me.client.call("PUT", "/people/me/details", { city: "Aqaba" });
    const postId = await post(me.client, "Sunday run to the Dead Sea");
    const res = await open(`/posts/${postId}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(res.headers.get("cache-control")).toMatch(/private, max-age=\d{1,2}$/);
    expect(res.body).toMatchObject({
      id: postId,
      body: "Sunday run to the Dead Sea",
      author: { id: me.id, username: me.username, displayName: "Public Poster" },
      likeCount: 0,
      commentCount: 0,
    });
    // Nothing that is about the person asking, and nothing private.
    const text = JSON.stringify(res.body);
    for (const word of ["likedByMe", "savedByMe", "mine", "canEdit", "email", "Aqaba", me.email])
      expect(text).not.toContain(word);
  });

  it("shows a listing without the seller's phone", async () => {
    const me = await sharer("Public Seller");
    const created = await me.client.call("POST", "/market/listings", {
      category: "part",
      title: "BBS rims 18 inch",
      partType: "wheels",
      condition: "used",
      price: 650,
      currency: "JOD",
      city: "Irbid",
      phone: "+962 79 123-4567",
      whatsapp: true,
    });
    expect(created.status).toBe(201);
    const res = await open(`/listings/${created.body.id}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(res.body).toMatchObject({
      id: created.body.id,
      title: "BBS rims 18 inch",
      price: 650,
      city: "Irbid",
      seller: { id: me.id, displayName: "Public Seller" },
    });
    expect(JSON.stringify(res.body)).not.toContain("123-4567");

    // A closed listing is not shown.
    await me.client.call("POST", `/market/listings/${created.body.id}/close`);
    expect((await open(`/listings/${created.body.id}`)).status).toBe(404);
  });

  it("shows a profile with only name, cars and posts (by username or id)", async () => {
    const me = await sharer("Public Profile");
    const fan = await person("A Follower");
    await fan.client.call("PUT", `/people/id/${me.id}/follow`);
    await me.client.call("PATCH", "/people/me", { bio: "Private-ish bio words" });
    await me.client.call("POST", "/garage/cars", { make: "Toyota", model: "GR86", year: 2022 });
    const postId = await post(me.client, "My first public post");

    const res = await open(`/people/${me.username}`);
    expect(res.status).toBe(200);
    expect(res.body.person).toMatchObject({
      id: me.id,
      username: me.username,
      displayName: "Public Profile",
    });
    expect(res.body.cars).toEqual([expect.objectContaining({ title: "2022 Toyota GR86" })]);
    expect(res.body.posts.map((p: { id: string }) => p.id)).toContain(postId);
    const text = JSON.stringify(res.body);
    for (const word of ["followers", "following", "Private-ish", "groups", me.email, "A Follower"])
      expect(text).not.toContain(word);
    expect((await open(`/people/${me.id}`)).body.person.id).toBe(me.id);
  });

  it("never shows a private-group post, but shows a public-group post", async () => {
    const me = await sharer("Group Poster");
    const secret = (
      await me.client.call("POST", "/groups", { name: `Secret ${Date.now()}`, visibility: "private" })
    ).body as { id: string };
    const open_ = (
      await me.client.call("POST", "/groups", { name: `Open ${Date.now()}`, visibility: "public" })
    ).body as { id: string };
    const inSecret = await post(me.client, "Only for members", secret.id);
    const inOpen = await post(me.client, "For anyone", open_.id);
    expect((await open(`/posts/${inSecret}`)).status).toBe(404);
    expect((await open(`/posts/${inOpen}`)).status).toBe(200);
    // The profile lists no group posts at all.
    const profile = await open(`/people/${me.id}`);
    expect(JSON.stringify(profile.body)).not.toContain("Only for members");
  });

  it("never shows a removed post", async () => {
    const me = await sharer("Removing Poster");
    const postId = await post(me.client, "Soon gone");
    expect((await open(`/posts/${postId}`)).status).toBe(200);
    await me.client.call("DELETE", `/posts/${postId}`);
    expect((await open(`/posts/${postId}`)).status).toBe(404);
  });

  it("hides a suspended or banned account and all its things", async () => {
    const admin = await person("Revo Admin", { email: "admin@test.revo" });
    const me = await sharer("Soon Suspended");
    const postId = await post(me.client, "Before the suspension");
    expect((await open(`/posts/${postId}`)).status).toBe(200);
    expect((await admin.client.call("POST", "/admin/suspend", { accountId: me.id, days: 3 })).status).toBe(
      204,
    );
    expect((await open(`/posts/${postId}`)).status).toBe(404);
    expect((await open(`/people/${me.id}`)).status).toBe(404);
  });

  it("hides an account waiting for deletion, and a deleted account", async () => {
    const admin = await person("Revo Admin", { email: "admin@test.revo" });
    const me = await sharer("Leaving Sharer");
    const postId = await post(me.client, "Goodbye public");
    await me.client.call("POST", "/auth/delete/code");
    expect((await me.client.call("POST", "/auth/delete", { code: DEV_CODE })).status).toBe(200);
    expect((await open(`/posts/${postId}`)).status).toBe(404);
    expect((await open(`/people/${me.username}`)).status).toBe(404);

    expect((await admin.client.call("POST", "/admin/purge-accounts", { force: me.id })).status).toBe(200);
    expect((await open(`/posts/${postId}`)).status).toBe(404);
    expect((await open(`/people/${me.id}`)).status).toBe(404);
  });

  it("keeps block rules for a signed-in person who opens the public link", async () => {
    const me = await sharer("Blocker Sharer");
    const other = await person("Blocked Reader");
    const postId = await post(me.client, "Not for blocked people");
    await me.client.call("PUT", `/people/id/${other.id}/block`);
    expect((await open(`/posts/${postId}`, other.client)).status).toBe(404);
    expect((await open(`/people/${me.id}`, other.client)).status).toBe(404);
    expect((await open(`/posts/${postId}`)).status).toBe(200);
  });

  it("answers the same 'not available' for missing, off, hidden and banned, so names can't be probed", async () => {
    const off = await person("Links Off");
    const offPost = await post(off.client, "Off post");
    const answers = [
      await open("/people/no-such-person-here"),
      await open(`/people/${off.username}`),
      await open("/posts/00000000-0000-0000-0000-000000000000"),
      await open(`/posts/${offPost}`),
      await open("/listings/00000000-0000-0000-0000-000000000000"),
    ].map(notAvailable);
    for (const answer of answers) {
      expect(answer).toEqual(answers[0]);
      expect(answer.status).toBe(404);
    }
  });
});

describe("public links: link previews (Open Graph)", () => {
  const page = (path: string, headers: Record<string, string> = {}) =>
    fetch(`${SITE}${path}`, { headers }).then(async (r) => ({ res: r, html: await r.text() }));
  const meta = (html: string, key: string) =>
    html.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`))?.[1];

  it("puts the post's title, short text and image in the page head, escaped", async () => {
    const me = await sharer("Preview <Poster>");
    const long = `Track day "at" Petra & more ${"words ".repeat(60)}`;
    const postId = await post(me.client, long, undefined, true);
    const { res, html } = await page(`/posts/${postId}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(meta(html, "og:title")).toBe("Preview &lt;Poster&gt; on Revo");
    expect(res.headers.get("vary")).toContain("Cookie");
    // A signed-in person gets the plain app page, still marked as differing by cookie.
    const member = await page(`/posts/${postId}`, { Cookie: me.client.cookie });
    expect(member.res.headers.get("vary")).toContain("Cookie");
    expect(meta(member.html, "og:title")).not.toBe("Preview &lt;Poster&gt; on Revo");
    const description = meta(html, "og:description")!;
    expect(description.startsWith("Track day &quot;at&quot; Petra &amp; more")).toBe(true);
    expect(description.length).toBeLessThan(220);
    expect(meta(html, "og:url")).toBe(`${SITE}/posts/${postId}`);
    expect(meta(html, "twitter:card")).toBe("summary_large_image");
    expect(meta(html, "og:image")).toMatch(new RegExp(`^${SITE}/api/v1/photos/[0-9a-f-]{36}\\?w=960$`));
    // The old site-wide description is replaced, not repeated.
    expect(html.match(/name="description"/g)?.length ?? 0).toBeLessThanOrEqual(1);
  });

  it("shows only a generic Revo preview when the link is off, hidden or missing", async () => {
    const off = await person("Secret Name Person");
    const postId = await post(off.client, "Secret words in the post");
    for (const path of [`/posts/${postId}`, `/people/${off.username}`, "/posts/nope", "/market/nope"]) {
      const { res, html } = await page(path);
      expect(res.status).toBe(200); // the app still loads and shows "not available"
      expect(res.headers.get("x-robots-tag")).toContain("noindex");
      expect(html).not.toContain("Secret");
      expect(html).not.toContain("/api/v1/photos");
      expect(html).toContain('<meta name="robots" content="noindex">');
      expect(meta(html, "og:title")).toBe("Revo");
    }
  });

  it("serves a listing preview on the app's own /market/:id address", async () => {
    const me = await sharer("Market Preview");
    const created = await me.client.call("POST", "/market/listings", {
      category: "part",
      title: "Recaro seats pair",
      partType: "interior",
      condition: "used",
      price: 300,
      currency: "JOD",
      city: "Amman",
    });
    expect(created.status).toBe(201);
    const { html } = await page(`/market/${created.body.id}`);
    expect(meta(html, "og:title")).toContain("Recaro seats pair");
    expect(meta(html, "og:description")).toContain("300");
  });

  it("leaves other app pages alone", async () => {
    const { res } = await page("/market/new");
    expect(res.headers.get("x-robots-tag")).toBeNull();
  });
});
