import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import * as repo from "../../alerts/src/repository";
import { BASE, Client, DEV_CODE, eventually, uniqueEmail } from "./helpers";

/** Phone app push tokens (ADR 0080): one per phone, only from that phone's own sign-in. */
const PASSWORD = "correct-horse-battery";
const TOKEN = "fcm-token:0123456789_abcdefghijklmnop-XYZ";

function headers(device: string, access?: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "X-Revo-Device-Id": device,
    "X-Revo-Device-Name": "Phone",
    ...(access
      ? { Authorization: `Bearer ${access}` }
      : { "X-Revo-Client": "web", "X-Revo-Session": "token" }),
  };
}

async function call(method: string, path: string, h: Record<string, string>, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const newDevice = () => `phone-${crypto.randomUUID()}`;

async function signIn(device: string, email: string, signUp = false) {
  const res = signUp
    ? await call("POST", "/auth/sign-up", headers(device), {
        displayName: "Push Phone",
        email,
        password: PASSWORD,
      })
    : await call("POST", "/auth/sign-in", headers(device), { email, password: PASSWORD });
  expect(res.status).toBeLessThan(300);
  const access = res.body.tokens.accessToken as string;
  if (signUp) await call("POST", "/auth/email/verify", headers(device, access), { code: DEV_CODE });
  return access;
}

const isOn = async (device: string, access: string) =>
  (await call("GET", "/push/device", headers(device, access))).body.on as boolean;
const save = (device: string, access: string, body: unknown = { platform: "android", token: TOKEN }) =>
  call("PUT", "/push/device", headers(device, access), body);

describe("phone app push tokens", () => {
  it("saves this phone's token, and forgets it on sign-out or when the sign-in is ended elsewhere", async () => {
    const email = uniqueEmail();
    const phone = newDevice();
    let access = await signIn(phone, email, true);
    expect(await isOn(phone, access)).toBe(false);
    expect((await save(phone, access, { platform: "android", token: "x" })).status).toBe(400);
    expect((await save(phone, access, { platform: "android", token: `${TOKEN} <script>` })).status).toBe(400);
    expect((await save(phone, access, { platform: "android", token: "a".repeat(513) })).status).toBe(400);
    expect((await save(phone, access, { platform: "web", token: TOKEN })).status).toBe(400);
    expect((await save(phone, access)).status).toBe(204);
    expect(await isOn(phone, access)).toBe(true);
    // Turned off on the phone.
    expect((await call("DELETE", "/push/device", headers(phone, access))).status).toBe(204);
    expect(await isOn(phone, access)).toBe(false);

    // Signing out forgets it.
    await save(phone, access);
    expect((await call("POST", "/auth/sign-out", headers(phone, access))).status).toBe(204);
    access = await signIn(phone, email);
    expect(await isOn(phone, access)).toBe(false);

    // Ending this phone's sign-in from another device forgets it too.
    await save(phone, access);
    const other = newDevice();
    const otherAccess = await signIn(other, email);
    const list = (await call("GET", "/auth/devices", headers(other, otherAccess))).body.devices as {
      id: string;
      current: boolean;
    }[];
    const phoneSession = list.find((d) => !d.current)!;
    expect(
      (await call("DELETE", `/auth/devices/${phoneSession.id}`, headers(other, otherAccess))).status,
    ).toBe(204);
    const back = await signIn(phone, email);
    expect(await isOn(phone, back)).toBe(false);
  });

  it("only takes the phone's own id from its own sign-in, and never another account's phone", async () => {
    const phone = newDevice();
    const a = await signIn(phone, uniqueEmail(), true);
    expect((await save(phone, a)).status).toBe(204);

    // Another id than the one this sign-in was made with.
    expect((await save(newDevice(), a)).status).toBe(403);
    expect((await call("GET", "/push/device", headers(newDevice(), a))).status).toBe(403);

    // B signs in with A's phone id (a copied id, or A never signed out): A's phone stays A's.
    const b = await signIn(phone, uniqueEmail(), true);
    expect((await save(phone, b, { platform: "android", token: `${TOKEN}-b` })).status).toBe(409);
    expect(await isOn(phone, b)).toBe(false);
    expect(await isOn(phone, a)).toBe(true);
    // B turning it off does not remove A's.
    expect((await call("DELETE", "/push/device", headers(phone, b))).status).toBe(204);
    expect(await isOn(phone, a)).toBe(true);
  });

  it("refuses a browser (cookie) sign-in and asks for one", async () => {
    expect((await call("GET", "/push/device", headers(newDevice()))).status).toBe(401);
    const web = new Client();
    await web.call("POST", "/auth/sign-up", { displayName: "Web", email: uniqueEmail(), password: PASSWORD });
    await eventually(async () => ((await web.call("GET", "/people/me")).status === 200 ? true : undefined));
    expect((await web.call("GET", "/push/device")).status).toBe(403);
  });
});

/** The alerts database on Node's SQLite, so the push-token SQL runs for real. */
function alertsDb() {
  const sqlite = new DatabaseSync(":memory:");
  const dir = new URL("../../alerts/migrations/", import.meta.url).pathname;
  for (const file of readdirSync(dir).sort()) sqlite.exec(readFileSync(dir + file, "utf8"));
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...values: unknown[]) => statement(sql, values),
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } }),
  });
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (list: ReturnType<typeof statement>[]) => {
      const results = [];
      for (const s of list) results.push(await s.run());
      return results;
    },
  } as unknown as D1Database;
}

describe("push token rows", () => {
  const at = "2026-12-31T10:00:00.000Z";
  const row = (deviceId: string, accountId: string, sessionId: string, token: string) => ({
    deviceId,
    accountId,
    sessionId,
    platform: "android",
    token,
  });

  it("never moves a phone to another account, and keeps one row per token in an account", async () => {
    const db = alertsDb();
    expect(await repo.savePushDevice(db, row("d1", "a", "s1", "t1"), at)).toBe(true);
    expect(await repo.savePushDevice(db, row("d1", "b", "s2", "t2"), at)).toBe(false);
    expect(await repo.hasPushDevice(db, "a", "d1")).toBe(true);
    expect(await repo.pushDeviceTokens(db, "b")).toEqual([]);
    // A new token or sign-in for the same account replaces the row.
    expect(await repo.savePushDevice(db, row("d1", "a", "s3", "t1b"), at)).toBe(true);
    expect(await repo.pushDeviceTokens(db, "a")).toEqual([{ platform: "android", token: "t1b" }]);
    // Installed again (new phone id), same token: only the new row stays.
    expect(await repo.savePushDevice(db, row("d2", "a", "s4", "t1b"), at)).toBe(true);
    expect(await repo.hasPushDevice(db, "a", "d1")).toBe(false);
    expect(await repo.hasPushDevice(db, "a", "d2")).toBe(true);
    // Another account's row with the same token is left alone.
    await repo.savePushDevice(db, row("d9", "c", "s9", "shared"), at);
    await repo.savePushDevice(db, row("d8", "a", "s8", "shared"), at);
    expect(await repo.hasPushDevice(db, "c", "d9")).toBe(true);
  });

  it("forgets sign-ins one by one or many at once, and erases an account's phones and browsers", async () => {
    const db = alertsDb();
    await repo.savePushDevice(db, row("d1", "a", "s1", "t1"), at);
    await repo.savePushDevice(db, row("d2", "a", "s2", "t2"), at);
    await repo.savePushDevice(db, row("d3", "b", "s3", "t3"), at);
    expect(await repo.pushDeviceSessions(db, "", 2)).toEqual(["s1", "s2"]);
    expect(await repo.pushDeviceSessions(db, "s2", 2)).toEqual(["s3"]);
    await repo.deletePushDevicesOfSessions(db, ["s1", "s3", "gone"]);
    expect(await repo.pushDeviceSessions(db, "", 10)).toEqual(["s2"]);
    await repo.deletePushDevicesOfSession(db, "s2");
    expect(await repo.pushDeviceTokens(db, "a")).toEqual([]);

    await repo.savePushDevice(db, row("d4", "c", "s4", "t4"), at);
    await repo.saveSubscription(db, "c", "https://fcm.googleapis.com/fcm/send/c", at, 10);
    await repo.deletePushDevicesOfAccount(db, "c");
    expect(await repo.pushDeviceTokens(db, "c")).toEqual([]);
    expect(await repo.subscriptionEndpoints(db, "c")).toEqual([]);
  });
});
