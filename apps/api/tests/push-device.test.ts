import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import * as repo from "../../alerts/src/repository";
import { BASE, DEV_CODE, uniqueEmail } from "./helpers";

/** Phone app push tokens (ADR 0080): one per phone, gone when its sign-in ends. */
const PASSWORD = "correct-horse-battery";
const TOKEN = "fcm-token-0123456789abcdefghijklmnop";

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

describe("phone app push tokens", () => {
  it("saves this phone's token, and forgets it on sign-out or when the sign-in is ended elsewhere", async () => {
    const email = uniqueEmail();
    const phone = newDevice();
    let access = await signIn(phone, email, true);
    expect(await isOn(phone, access)).toBe(false);
    expect(
      (await call("PUT", "/push/device", headers(phone, access), { platform: "android", token: "x" })).status,
    ).toBe(400);
    expect(
      (await call("PUT", "/push/device", headers(phone, access), { platform: "web", token: TOKEN })).status,
    ).toBe(400);
    expect(
      (await call("PUT", "/push/device", headers("bad id", access), { platform: "android", token: TOKEN }))
        .status,
    ).toBe(400);
    expect(
      (await call("PUT", "/push/device", headers(phone, access), { platform: "android", token: TOKEN }))
        .status,
    ).toBe(204);
    expect(await isOn(phone, access)).toBe(true);
    // Turned off on the phone.
    expect((await call("DELETE", "/push/device", headers(phone, access))).status).toBe(204);
    expect(await isOn(phone, access)).toBe(false);

    // Signing out forgets it.
    await call("PUT", "/push/device", headers(phone, access), { platform: "android", token: TOKEN });
    expect((await call("POST", "/auth/sign-out", headers(phone, access))).status).toBe(204);
    access = await signIn(phone, email);
    expect(await isOn(phone, access)).toBe(false);

    // Ending this phone's sign-in from another device forgets it too.
    await call("PUT", "/push/device", headers(phone, access), { platform: "android", token: TOKEN });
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

  it("needs a signed-in phone", async () => {
    expect((await call("GET", "/push/device", headers(newDevice()))).status).toBe(401);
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
      for (const s of list) await s.run();
    },
  } as unknown as D1Database;
}

describe("push token rows", () => {
  it("keeps one row per phone, moves a token to its new phone, and erases an account's phones and browsers", async () => {
    const db = alertsDb();
    const at = "2026-12-31T10:00:00.000Z";
    await repo.savePushDevice(
      db,
      { deviceId: "d1", accountId: "a", sessionId: "s1", platform: "android", token: "t1" },
      at,
    );
    await repo.savePushDevice(
      db,
      { deviceId: "d1", accountId: "b", sessionId: "s2", platform: "android", token: "t2" },
      at,
    );
    expect(await repo.hasPushDevice(db, "a", "d1")).toBe(false);
    expect(await repo.pushDeviceTokens(db, "b")).toEqual([{ platform: "android", token: "t2" }]);
    await repo.savePushDevice(
      db,
      { deviceId: "d2", accountId: "b", sessionId: "s3", platform: "android", token: "t2" },
      at,
    );
    expect(await repo.pushDeviceTokens(db, "b")).toEqual([{ platform: "android", token: "t2" }]);
    expect(await repo.hasPushDevice(db, "b", "d1")).toBe(false);

    await repo.deletePushDevicesOfSession(db, "s3");
    expect(await repo.pushDeviceTokens(db, "b")).toEqual([]);

    await repo.savePushDevice(
      db,
      { deviceId: "d3", accountId: "c", sessionId: "s4", platform: "ios", token: "t3" },
      at,
    );
    await repo.saveSubscription(db, "c", "https://fcm.googleapis.com/fcm/send/c", at, 10);
    await repo.deletePushDevicesOfAccount(db, "c");
    expect(await repo.pushDeviceTokens(db, "c")).toEqual([]);
    expect(await repo.subscriptionEndpoints(db, "c")).toEqual([]);
  });
});
