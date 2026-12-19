import { describe, expect, it } from "vitest";
import { Client, DEV_CODE, eventually, uniqueEmail } from "./helpers";

const password = "correct-horse-battery";
const wrongCode = "000000";

async function newPerson() {
  const client = new Client(false);
  const email = uniqueEmail();
  const res = await client.call("POST", "/auth/sign-up", { displayName: "Sami Nasser", email, password });
  expect(res.status).toBe(201);
  return { client, email, user: res.body };
}

describe("confirming the email after sign-up", () => {
  it("starts unconfirmed: the person can look around but not post", async () => {
    const { client, user } = await newPerson();
    expect(user.emailVerified).toBe(false);

    expect((await client.call("GET", "/posts/feed")).status).toBe(200);
    const post = await client.call("POST", "/posts", { body: "First drive" });
    expect(post.status).toBe(403);
    expect(post.body.detail).toBe("Confirm your email first");
  });

  it("confirms with the right code, then posting works", async () => {
    const { client } = await newPerson();

    const confirmed = await client.call("POST", "/auth/email/verify", { code: DEV_CODE });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.emailVerified).toBe(true);
    expect((await client.call("GET", "/auth/session")).body.emailVerified).toBe(true);
    expect((await client.call("POST", "/posts", { body: "First drive" })).status).toBe(201);

    // The code is used up; confirming again is harmless.
    expect((await client.call("POST", "/auth/email/verify", { code: wrongCode })).status).toBe(200);
  });

  it("rejects wrong codes and stops after 5 tries", async () => {
    const { client } = await newPerson();

    for (let i = 0; i < 5; i++) {
      const res = await client.call("POST", "/auth/email/verify", { code: wrongCode });
      expect(res.status).toBe(400);
      expect(res.body.fields.code).toBe("code.wrong");
    }
    // Even the right code no longer works; a new one is needed.
    const blocked = await client.call("POST", "/auth/email/verify", { code: DEV_CODE });
    expect(blocked.body.fields.code).toBe("code.tooMany");
  });

  it("checks the code's shape before anything else", async () => {
    const { client } = await newPerson();
    const res = await client.call("POST", "/auth/email/verify", { code: "12ab" });
    expect(res.status).toBe(400);
    expect(res.body.fields.code).toBe("code.invalid");
  });

  it("sends a new code at most once a minute", async () => {
    const { client } = await newPerson();
    // The sign-up email went out moments ago.
    const res = await client.call("POST", "/auth/email/code");
    expect(res.status).toBe(400);
    expect(res.body.fields.code).toBe("code.wait");
  });

  it("needs a signed-in person", async () => {
    expect((await new Client().call("POST", "/auth/email/verify", { code: DEV_CODE })).status).toBe(401);
  });
});

describe("forgot password", () => {
  it("gives the same answer for any email, so accounts cannot be discovered", async () => {
    const { email } = await newPerson();
    const known = await new Client().call("POST", "/auth/password/forgot", { email });
    const unknown = await new Client().call("POST", "/auth/password/forgot", { email: uniqueEmail() });
    expect(known.status).toBe(204);
    expect(unknown.status).toBe(204);
  });

  it("resets the password with the code, signs out old sessions and confirms the email", async () => {
    const { client: oldDevice, email } = await newPerson();
    await new Client().call("POST", "/auth/password/forgot", { email });

    const phone = new Client();
    // The email is sent in the background, so the code can take a moment to exist.
    const reset = await eventually(async () => {
      const res = await phone.call("POST", "/auth/password/reset", {
        email,
        code: DEV_CODE,
        password: "a-brand-new-password",
      });
      return res.status === 200 ? res : undefined;
    });
    expect(reset.status).toBe(200);
    expect(reset.body).toMatchObject({ email, emailVerified: true });
    expect((await phone.call("GET", "/auth/session")).status).toBe(200);

    // The other device is signed out.
    expect((await oldDevice.call("GET", "/auth/session")).status).toBe(401);
    // Only the new password works now.
    expect((await new Client().call("POST", "/auth/sign-in", { email, password })).status).toBe(401);
    expect(
      (await new Client().call("POST", "/auth/sign-in", { email, password: "a-brand-new-password" })).status,
    ).toBe(200);
    // The code was used up.
    const again = await new Client().call("POST", "/auth/password/reset", {
      email,
      code: DEV_CODE,
      password: "yet-another-password",
    });
    expect(again.body.fields.code).toBe("code.expired");
  });

  it("answers an unknown email like an account without a code", async () => {
    const res = await new Client().call("POST", "/auth/password/reset", {
      email: uniqueEmail(),
      code: DEV_CODE,
      password: "a-brand-new-password",
    });
    expect(res.status).toBe(400);
    expect(res.body.fields.code).toBe("code.expired");
  });

  it("does not accept the sign-up code as a reset code", async () => {
    const { email } = await newPerson();
    const res = await new Client().call("POST", "/auth/password/reset", {
      email,
      code: DEV_CODE,
      password: "a-brand-new-password",
    });
    expect(res.body.fields.code).toBe("code.expired");
  });
});
