import { describe, expect, it } from "vitest";
import { Client, eventually, uniqueEmail } from "./helpers";

async function person(name: string, email = uniqueEmail()) {
  let client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email,
    password: "correct-horse-battery",
  });
  if (res.status !== 201) {
    client = new Client();
    await client.call("POST", "/auth/sign-in", { email, password: "correct-horse-battery" });
  }
  const id = ((await client.call("GET", "/auth/session")).body as { id: string }).id;
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id, email };
}

type Session = { isAdmin?: boolean; adminRole?: string | null };
type AdminList = { admins: { id: string; email: string; name: string }[] };

describe("admins (ADR 0048)", () => {
  it("the super admin adds and removes admins by email; admins can't touch the super admin", async () => {
    const boss = await person("Boss", "admin@test.revo"); // super admin (ADMIN_IDS)
    const helper = await person("Helper");
    const other = await person("Other");

    expect(((await boss.client.call("GET", "/auth/session")).body as Session).adminRole).toBe("super");
    expect(((await helper.client.call("GET", "/auth/session")).body as Session).isAdmin).toBe(false);
    // Not admins yet: the admin area doesn't exist for them.
    expect((await helper.client.call("GET", "/admin/overview")).status).toBe(404);

    // Unknown email: 404. Then add by email (any letter case).
    expect((await boss.client.call("POST", "/admin/admins", { email: "nobody@nowhere.test" })).status).toBe(
      404,
    );
    expect(
      (await boss.client.call("POST", "/admin/admins", { email: helper.email.toUpperCase() })).status,
    ).toBe(201);
    expect((await boss.client.call("POST", "/admin/admins", { email: helper.email })).status).toBe(409);
    const list = (await boss.client.call("GET", "/admin/admins")).body as AdminList;
    expect(list.admins.map((a) => a.id)).toContain(helper.id);

    // The new admin sees the dashboard and reports, with the lower role.
    const session = (await helper.client.call("GET", "/auth/session")).body as Session;
    expect(session).toMatchObject({ isAdmin: true, adminRole: "admin" });
    expect((await helper.client.call("GET", "/admin/overview")).status).toBe(200);
    expect((await helper.client.call("GET", "/admin/reports")).status).toBe(200);

    // ...but can't manage admins, suspend the super admin or another admin.
    expect((await helper.client.call("GET", "/admin/admins")).status).toBe(403);
    expect((await helper.client.call("POST", "/admin/admins", { email: other.email })).status).toBe(403);
    expect((await helper.client.call("DELETE", `/admin/admins/${helper.id}`)).status).toBe(403);
    expect((await helper.client.call("POST", "/admin/suspend", { accountId: boss.id, days: 3 })).status).toBe(
      403,
    );
    // Nor a normal person: the AI decides, admins can't act on cases (ADR 0067).
    expect(
      (await helper.client.call("POST", "/admin/suspend", { accountId: other.id, days: 3 })).status,
    ).toBe(403);

    // The super admin can't be added as an admin or removed.
    expect((await boss.client.call("POST", "/admin/admins", { email: "admin@test.revo" })).status).toBe(409);
    expect((await boss.client.call("DELETE", `/admin/admins/${boss.id}`)).status).toBe(404);

    // Removing: the person loses access at once.
    expect((await boss.client.call("DELETE", `/admin/admins/${helper.id}`)).status).toBe(204);
    expect((await helper.client.call("GET", "/admin/overview")).status).toBe(404);
  });
});
