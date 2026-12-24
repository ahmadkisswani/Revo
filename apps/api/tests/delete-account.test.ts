import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, DEV_CODE, eventually, uniqueEmail } from "./helpers";

const PASSWORD = "correct-horse-battery";

async function person(name: string) {
  const client = new Client();
  const email = uniqueEmail();
  const res = await client.call("POST", "/auth/sign-up", { displayName: name, email, password: PASSWORD });
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id: res.body.id as string, email };
}

async function post(client: Client, body: string) {
  const form = new FormData();
  form.set("body", body);
  const res = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
    body: form,
  });
  return ((await res.json()) as { id: string }).id;
}

describe("delete my account", () => {
  it("needs the emailed code, then hides everything and signs out everywhere", async () => {
    const me = await person("Leaving Soon");
    const other = await person("Still Here");
    const postId = await post(me.client, "Goodbye post");
    const phone = new Client(false);
    await phone.call("POST", "/auth/sign-in", { email: me.email, password: PASSWORD });

    expect((await me.client.call("POST", "/auth/delete", { code: DEV_CODE })).status).toBe(400); // no code sent yet
    expect((await me.client.call("POST", "/auth/delete/code")).body).toEqual({ sent: true });
    expect((await me.client.call("POST", "/auth/delete", { code: "000000" })).body.fields).toEqual({
      code: "code.wrong",
    });
    const done = await me.client.call("POST", "/auth/delete", { code: DEV_CODE });
    expect(done.status).toBe(200);
    expect(Date.parse(done.body.deleteAfter) - Date.now()).toBeGreaterThan(29 * 86_400_000);

    // Signed out on every device.
    expect((await me.client.call("GET", "/auth/session")).status).toBe(401);
    expect((await phone.call("GET", "/auth/session")).status).toBe(401);
    // Hidden from everyone else.
    expect((await other.client.call("GET", `/people/id/${me.id}`)).status).toBe(404);
    expect((await other.client.call("GET", `/posts/${postId}`)).status).toBe(404);
    expect((await other.client.call("POST", "/chats", { to: me.id })).status).toBe(404);
  });

  it("is cancelled by signing in again within 30 days: everything comes back", async () => {
    const me = await person("Changed Mind");
    const other = await person("Friend Of Mind");
    const postId = await post(me.client, "Still mine");
    await me.client.call("POST", "/auth/delete/code");
    await me.client.call("POST", "/auth/delete", { code: DEV_CODE });
    expect((await other.client.call("GET", `/posts/${postId}`)).status).toBe(404);

    const back = new Client();
    const signIn = await back.call("POST", "/auth/sign-in", { email: me.email, password: PASSWORD });
    expect(signIn.status).toBe(200);
    expect(signIn.body.deletionCancelled).toBe(true);
    expect((await other.client.call("GET", `/people/id/${me.id}`)).status).toBe(200);
    expect((await other.client.call("GET", `/posts/${postId}`)).status).toBe(200);
  });
});
