import { describe, expect, it } from "vitest";
import { BASE, Client, DEV_CODE, eventually, uniqueEmail } from "./helpers";

/**
 * Phone apps (ADR 0074): a sign-in gives a 15-minute access token and a refresh token that is
 * swapped for a new pair on every refresh. Using an old refresh token again signs the device out.
 */
const PASSWORD = "correct-horse-battery";
const DEVICE_NAME = "هاتف أحمد";

interface Tokens {
  accessToken: string;
  accessExpiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
}

/** What a phone app sends: no cookie; the client header only while it has no token yet. */
function appHeaders(device: string, access?: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "X-Revo-Device-Id": device,
    "X-Revo-Device-Name": encodeURIComponent(DEVICE_NAME),
    ...(access
      ? { Authorization: `Bearer ${access}` }
      : { "X-Revo-Client": "web", "X-Revo-Session": "token" }),
  };
}

async function call(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

const bearer = (access: string) => ({
  Authorization: `Bearer ${access}`,
  "Content-Type": "application/json",
});
const newDevice = () => `device-${crypto.randomUUID()}`;

/** Signs up in token mode, confirms the email with the bearer token, and returns the tokens. */
async function appSignUp(device = newDevice(), email = uniqueEmail()) {
  const res = await call("POST", "/auth/sign-up", appHeaders(device), {
    displayName: "Phone Driver",
    email,
    password: PASSWORD,
  });
  expect(res.status).toBe(201);
  expect(res.headers.get("Set-Cookie") ?? "").not.toContain("revo_session");
  const tokens = res.body.tokens as Tokens;
  expect(
    (await call("POST", "/auth/email/verify", bearer(tokens.accessToken), { code: DEV_CODE })).status,
  ).toBe(200);
  return { tokens, device, email, id: res.body.id as string };
}

const refresh = (device: string, refreshToken: string) =>
  call("POST", "/auth/token/refresh", appHeaders(device), { refreshToken });

const session = (access: string) => call("GET", "/auth/session", bearer(access));

describe("phone app sign-in tokens", () => {
  it("signs in, calls with the access token, and rotates the refresh token", async () => {
    const { tokens, device, email } = await appSignUp();
    expect(tokens.accessToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(tokens.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const accessLeft = Date.parse(tokens.accessExpiresAt) - Date.now();
    expect(accessLeft).toBeGreaterThan(14 * 60_000);
    expect(accessLeft).toBeLessThanOrEqual(15 * 60_000);
    expect(Date.parse(tokens.refreshExpiresAt) - Date.now()).toBeGreaterThan(59 * 86_400_000);

    expect((await session(tokens.accessToken)).body.email).toBe(email);

    // Password sign-in in token mode, from a second phone.
    const other = newDevice();
    const signIn = await call("POST", "/auth/sign-in", appHeaders(other), { email, password: PASSWORD });
    expect(signIn.status).toBe(200);
    expect(signIn.body.email).toBe(email);
    expect((await session(signIn.body.tokens.accessToken)).status).toBe(200);

    const next = await refresh(device, tokens.refreshToken);
    expect(next.status).toBe(200);
    const fresh = next.body as Tokens;
    expect(fresh.refreshToken).not.toBe(tokens.refreshToken);
    expect(fresh.accessToken).not.toBe(tokens.accessToken);
    expect((await session(fresh.accessToken)).status).toBe(200);

    // And again with the new one.
    const third = await refresh(device, fresh.refreshToken);
    expect(third.status).toBe(200);
    expect((await session(third.body.accessToken)).status).toBe(200);
  });

  it("signs the device out when an old refresh token is used again (stolen token)", async () => {
    const { tokens, device } = await appSignUp();
    const fresh = (await refresh(device, tokens.refreshToken)).body as Tokens;

    const replay = await refresh(device, tokens.refreshToken);
    expect(replay.status).toBe(401);
    expect(replay.headers.get("Content-Type")).toContain("application/problem+json");

    // The whole family is gone: the newest refresh token and access token too.
    expect((await refresh(device, fresh.refreshToken)).status).toBe(401);
    expect((await session(fresh.accessToken)).status).toBe(401);
  });

  it("binds the refresh token to its device", async () => {
    const { tokens } = await appSignUp();
    expect((await refresh(newDevice(), tokens.refreshToken)).status).toBe(401);
    expect((await refresh(newDevice(), "x".repeat(43))).status).toBe(401);
  });

  it("needs a device id in token mode", async () => {
    const res = await call(
      "POST",
      "/auth/sign-up",
      { "Content-Type": "application/json", "X-Revo-Client": "web", "X-Revo-Session": "token" },
      { displayName: "No Device", email: uniqueEmail(), password: PASSWORD },
    );
    expect(res.status).toBe(400);
    expect(res.body.fields).toEqual({ device: "device.invalid" });
  });

  it("answers a wrong password and an unknown email the same way", async () => {
    const { email } = await appSignUp();
    const wrong = await call("POST", "/auth/sign-in", appHeaders(newDevice()), {
      email,
      password: "nope-nope",
    });
    const unknown = await call("POST", "/auth/sign-in", appHeaders(newDevice()), {
      email: uniqueEmail(),
      password: "nope-nope",
    });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect({ ...wrong.body, requestId: null }).toEqual({ ...unknown.body, requestId: null });
  });

  it("lists my signed-in devices and signs one out", async () => {
    const { tokens, device, email } = await appSignUp();
    const web = new Client();
    expect((await web.call("POST", "/auth/sign-in", { email, password: PASSWORD })).status).toBe(200);

    const list = await call("GET", "/auth/devices", bearer(tokens.accessToken));
    expect(list.status).toBe(200);
    const devices = list.body.devices as { id: string; name: string; app: boolean; current: boolean }[];
    expect(devices).toHaveLength(2);
    const phone = devices.find((d) => d.app)!;
    expect(phone).toMatchObject({ name: DEVICE_NAME, current: true });
    const browser = devices.find((d) => !d.app)!;
    expect(browser.current).toBe(false);

    // Signing in again on the same phone replaces its old sign-in, so the list stays short.
    const again = await call("POST", "/auth/sign-in", appHeaders(device), { email, password: PASSWORD });
    const latest = again.body.tokens as Tokens;
    expect((await session(tokens.accessToken)).status).toBe(401);
    expect((await call("GET", "/auth/devices", bearer(latest.accessToken))).body.devices).toHaveLength(2);

    // The phone signs the browser out.
    expect((await call("DELETE", `/auth/devices/${browser.id}`, bearer(latest.accessToken))).status).toBe(
      204,
    );
    expect((await web.call("GET", "/auth/session")).status).toBe(401);
    expect((await call("DELETE", `/auth/devices/${browser.id}`, bearer(latest.accessToken))).status).toBe(
      404,
    );

    // Someone else's device is not found.
    const stranger = await appSignUp();
    const theirs = (await call("GET", "/auth/devices", bearer(stranger.tokens.accessToken))).body.devices[0];
    expect((await call("DELETE", `/auth/devices/${theirs.id}`, bearer(latest.accessToken))).status).toBe(404);

    // Sign-out with the bearer token ends this phone: access and refresh token.
    expect((await call("POST", "/auth/sign-out", bearer(latest.accessToken))).status).toBe(204);
    expect((await session(latest.accessToken)).status).toBe(401);
    expect((await refresh(device, latest.refreshToken)).status).toBe(401);
  });

  it("ends the tokens when the password is reset", async () => {
    const { tokens, device, email } = await appSignUp();
    const other = new Client(false);
    await other.call("POST", "/auth/password/forgot", { email });
    const reset = await other.call("POST", "/auth/password/reset", {
      email,
      code: DEV_CODE,
      password: "another-long-password",
    });
    expect(reset.status).toBe(200);
    expect((await session(tokens.accessToken)).status).toBe(401);
    expect((await refresh(device, tokens.refreshToken)).status).toBe(401);
  });

  it("ends the tokens when the account is deleted", async () => {
    const { tokens, device } = await appSignUp();
    const auth = bearer(tokens.accessToken);
    expect((await call("POST", "/auth/delete/code", auth)).status).toBe(200);
    expect((await call("POST", "/auth/delete", auth, { code: DEV_CODE })).status).toBe(200);
    expect((await session(tokens.accessToken)).status).toBe(401);
    expect((await refresh(device, tokens.refreshToken)).status).toBe(401);
  });

  it("treats a suspended account like on the website: read only", async () => {
    const admin = new Client();
    const adminEmail = "admin@test.revo";
    const made = await admin.call("POST", "/auth/sign-up", {
      displayName: "Revo Admin",
      email: adminEmail,
      password: PASSWORD,
    });
    if (made.status !== 201)
      await admin.call("POST", "/auth/sign-in", { email: adminEmail, password: PASSWORD });

    const { tokens, id } = await appSignUp();
    await eventually(async () => ((await session(tokens.accessToken)).status === 200 ? true : undefined));
    expect((await admin.call("POST", "/admin/suspend", { accountId: id, days: 3 })).status).toBe(204);

    const write = await call("PUT", "/people/me/details", bearer(tokens.accessToken), { birthYear: 1990 });
    expect(write.status).toBe(403);
    expect(write.body.type).toMatch(/\/suspended$/);
    expect((await session(tokens.accessToken)).body.suspendedUntil).toBeTruthy();
  });

  it("still checks CSRF for cookie requests, also when a bearer header is added", async () => {
    const web = new Client();
    await web.call("POST", "/auth/sign-up", {
      displayName: "Web Driver",
      email: uniqueEmail(),
      password: PASSWORD,
    });
    const noHeader = { "X-Revo-Client": "" };
    expect((await web.call("POST", "/auth/sign-out", undefined, noHeader)).status).toBe(403);
    const { tokens } = await appSignUp();
    const mixed = await web.call("POST", "/auth/sign-out", undefined, {
      ...noHeader,
      Authorization: `Bearer ${tokens.accessToken}`,
    });
    expect(mixed.status).toBe(403);
    expect((await web.call("GET", "/auth/session")).status).toBe(200);
  });

  it("refuses the website's cookie token as a bearer token", async () => {
    const web = new Client();
    await web.call("POST", "/auth/sign-up", {
      displayName: "Cookie Driver",
      email: uniqueEmail(),
      password: PASSWORD,
    });
    const cookie = /revo_session=([^;]+)/.exec(web.cookie)?.[1];
    expect(cookie).toBeTruthy();
    expect((await session(cookie!)).status).toBe(401);
  });
});
