import { describe, expect, it } from "vitest";
import { BASE, Client, uniqueEmail } from "./helpers";

describe("sign-up", () => {
  it("creates an account, signs the person in and hides the password", async () => {
    const client = new Client();
    const email = uniqueEmail();

    const res = await client.call("POST", "/auth/sign-up", {
      displayName: "Lina Haddad",
      email: email.toUpperCase(),
      password: "correct-horse-battery",
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ email, displayName: "Lina Haddad" });
    expect(res.body.username).toMatch(/^linahaddad\d{4}$/);
    expect(JSON.stringify(res.body)).not.toContain("password");
    expect(res.headers.get("set-cookie")).toMatch(/revo_session=.+; Path=\/; HttpOnly; SameSite=Lax/);

    const session = await client.call("GET", "/auth/session");
    expect(session.status).toBe(200);
    expect(session.body.email).toBe(email);
  });

  it("gives names in other scripts a readable username", async () => {
    const res = await new Client().call("POST", "/auth/sign-up", {
      displayName: "أحمد",
      email: uniqueEmail(),
      password: "correct-horse-battery",
    });
    expect(res.status).toBe(201);
    expect(res.body.username).toMatch(/^driver\d{4}$/);
  });

  it("rejects a second account with the same email", async () => {
    const email = uniqueEmail();
    const body = { displayName: "Omar", email, password: "correct-horse-battery" };
    await new Client().call("POST", "/auth/sign-up", body);

    const res = await new Client().call("POST", "/auth/sign-up", body);

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("conflict");
    expect(res.body.fields.email).toBe("email.taken");
  });

  it("explains every invalid field in plain words", async () => {
    const res = await new Client().call("POST", "/auth/sign-up", {
      displayName: "",
      email: "not-an-email",
      password: "short",
    });

    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("application/problem+json");
    expect(res.body.fields).toEqual({
      displayName: "name.required",
      email: "email.invalid",
      password: "password.tooShort",
    });
  });
});

describe("sign-in and sign-out", () => {
  it("signs in with the right password and out again", async () => {
    const email = uniqueEmail();
    await new Client().call("POST", "/auth/sign-up", {
      displayName: "Sara",
      email,
      password: "correct-horse-battery",
    });

    const client = new Client();
    const signIn = await client.call("POST", "/auth/sign-in", { email, password: "correct-horse-battery" });
    expect(signIn.status).toBe(200);

    const signOut = await client.call("POST", "/auth/sign-out");
    expect(signOut.status).toBe(204);
    expect(client.cookie).toBe("");
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const email = uniqueEmail();
    await new Client().call("POST", "/auth/sign-up", {
      displayName: "Yazan",
      email,
      password: "correct-horse-battery",
    });

    const wrongPassword = await new Client().call("POST", "/auth/sign-in", {
      email,
      password: "wrong-password",
    });
    const unknownEmail = await new Client().call("POST", "/auth/sign-in", {
      email: uniqueEmail(),
      password: "wrong-password",
    });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.detail).toBe(unknownEmail.body.detail);
  });

  it("revokes the session on sign-out, even if the old cookie is replayed", async () => {
    const client = new Client();
    await client.call("POST", "/auth/sign-up", {
      displayName: "Nour",
      email: uniqueEmail(),
      password: "correct-horse-battery",
    });
    const stolenCookie = client.cookie;

    await client.call("POST", "/auth/sign-out");

    const replay = await fetch(`${BASE}/auth/session`, { headers: { Cookie: stolenCookie } });
    expect(replay.status).toBe(401);
  });
});

describe("request protection", () => {
  it("refuses writes without the client header", async () => {
    const res = await new Client().call(
      "POST",
      "/auth/sign-in",
      { email: uniqueEmail(), password: "x" },
      { "X-Revo-Client": "" },
    );
    expect(res.status).toBe(403);
  });

  it("refuses writes from a foreign origin", async () => {
    const res = await new Client().call(
      "POST",
      "/auth/sign-in",
      { email: uniqueEmail(), password: "x" },
      { Origin: "https://evil.example" },
    );
    expect(res.status).toBe(403);
  });

  it("answers unknown endpoints with a problem body", async () => {
    const res = await new Client().call("GET", "/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("not_found");
  });
});
