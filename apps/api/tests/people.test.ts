import { describe, expect, it } from "vitest";
import { Client, eventually, uniqueEmail } from "./helpers";

async function signedUpClient(name = "Lina Haddad") {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  return { client, account: res.body };
}

describe("profiles", () => {
  it("creates the profile from the user.registered event", async () => {
    const { client, account } = await signedUpClient();

    const profile = await eventually(async () => {
      const res = await client.call("GET", "/people/me");
      return res.status === 200 ? res.body : undefined;
    });

    expect(profile).toMatchObject({ id: account.id, username: account.username, displayName: "Lina Haddad" });
  });

  it("lets people edit only their own profile", async () => {
    const { client, account } = await signedUpClient("Omar Saleh");
    await eventually(async () =>
      (await client.call("GET", "/people/me")).status === 200 ? true : undefined,
    );

    const res = await client.call("PATCH", "/people/me", { bio: "E46 330i, weekend track days" });
    expect(res.status).toBe(200);
    expect(res.body.bio).toBe("E46 330i, weekend track days");

    const viewer = (await signedUpClient("Sara")).client;
    const seen = await viewer.call("GET", `/people/${account.username}`);
    expect(seen.body.bio).toBe("E46 330i, weekend track days");
    expect(JSON.stringify(seen.body)).not.toContain("@example.com");
  });

  it("needs a session", async () => {
    const res = await new Client().call("GET", "/people/me");
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("unauthenticated");
  });
});
