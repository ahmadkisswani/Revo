import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { isQuiet } from "../../alerts/src/push";
import { isPushEndpoint, publicKeyOf, vapidAuthorization } from "../../alerts/src/vapid";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

async function person(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id: res.body.id as string };
}

const b64 = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) =>
    c.charCodeAt(0),
  );

describe("phone notifications", () => {
  it("signs pushes so the push service can check them", async () => {
    const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ])) as CryptoKeyPair;
    const jwk = JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey));
    const header = await vapidAuthorization(
      "https://fcm.googleapis.com/fcm/send/abc",
      jwk,
      "mailto:x@example.com",
      1_000_000_000_000,
    );
    const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(header) ?? [];
    expect(key).toBe(publicKeyOf(jwk));
    const [h, c, sig] = (token ?? "").split(".");
    expect(JSON.parse(new TextDecoder().decode(b64(c ?? "")))).toEqual({
      aud: "https://fcm.googleapis.com",
      exp: 1_000_043_200,
      sub: "mailto:x@example.com",
    });
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      pair.publicKey,
      b64(sig ?? ""),
      new TextEncoder().encode(`${h}.${c}`),
    );
    expect(ok).toBe(true);
  });

  it("only accepts real push services as addresses", () => {
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/x")).toBe(true);
    expect(isPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    expect(isPushEndpoint("http://fcm.googleapis.com/x")).toBe(false);
    expect(isPushEndpoint("https://evil.example/fcm.googleapis.com")).toBe(false);
    expect(isPushEndpoint("https://169.254.169.254/latest")).toBe(false);
    expect(isPushEndpoint("https://fcm.googleapis.com:8443/x")).toBe(false);
  });

  it("keeps quiet at night in the person's own time", () => {
    const prefs = {
      likes: true,
      comments: true,
      follows: true,
      messages: true,
      groups: true,
      quiet: true,
      quietFrom: 23,
      quietTo: 7,
      tzOffset: 180,
    };
    expect(isQuiet(prefs, new Date("2026-12-23T21:30:00Z"))).toBe(true); // 00:30 in Amman
    expect(isQuiet(prefs, new Date("2026-12-23T09:00:00Z"))).toBe(false); // 12:00 in Amman
    expect(isQuiet({ ...prefs, quiet: false }, new Date("2026-12-23T21:30:00Z"))).toBe(false);
  });

  it("saves devices and settings, and tells the phone what happened without the message text", async () => {
    const a = await person("Lina Saleh");
    const b = await person("Omar");
    expect((await new Client().call("GET", "/push/key")).status).toBe(200);
    expect((await new Client().call("GET", "/push/latest")).status).toBe(401);
    expect(
      (await a.client.call("POST", "/push/subscriptions", { endpoint: "https://evil.example/x" })).status,
    ).toBe(400);
    expect(
      (
        await a.client.call("POST", "/push/subscriptions", {
          endpoint: "https://fcm.googleapis.com/fcm/send/test-a",
        })
      ).status,
    ).toBe(204);

    const settings = (await a.client.call("GET", "/push/settings")).body;
    expect(settings).toMatchObject({ likes: true, messages: true, quiet: false });
    const changed = { ...settings, likes: false, quiet: true, tzOffset: 180 };
    expect((await a.client.call("PUT", "/push/settings", changed)).body).toMatchObject({
      likes: false,
      quiet: true,
    });
    expect((await a.client.call("PUT", "/push/settings", { ...changed, quietFrom: 25 })).status).toBe(400);

    // Omar messages Lina: her phone is told who, never what.
    const chat = (await b.client.call("POST", "/chats", { to: a.id })).body as { id: string };
    const form = new FormData();
    form.set("body", "secret plans for the meet");
    await fetch(`${BASE}/chats/${chat.id}/messages`, {
      method: "POST",
      headers: { Cookie: b.client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
      body: form,
    });
    const latest = await eventually(async () => {
      const body = (await a.client.call("GET", "/push/latest")).body as {
        latest: { kind: string; actor: string; url: string } | null;
      };
      return body.latest ?? undefined;
    });
    expect(latest).toMatchObject({ kind: "request", actor: "Omar", url: `/chats/${chat.id}` });
    expect(JSON.stringify(latest)).not.toContain("secret");

    expect(
      (
        await a.client.call("DELETE", "/push/subscriptions", {
          endpoint: "https://fcm.googleapis.com/fcm/send/test-a",
        })
      ).status,
    ).toBe(204);
  });
});
