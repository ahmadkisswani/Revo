import { WebSocket } from "undici";
import { describe, expect, it } from "vitest";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

const ORIGIN = new URL(BASE).origin;
const LIVE_URL = `${ORIGIN.replace(/^http/, "ws")}/api/v1/live`;

async function person(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  await eventually(async () => (await client.call("GET", "/people/me")).status === 200 || undefined);
  return { client, id: (res.body as { id: string }).id };
}

/** Opens the live connection like the app does and collects what arrives. */
function connect(client: Client, origin = ORIGIN) {
  const received: unknown[] = [];
  const socket = new WebSocket(LIVE_URL, { headers: { Cookie: client.cookie, Origin: origin } });
  const opened = new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve());
    socket.addEventListener("error", () => reject(new Error("could not connect")));
  });
  socket.addEventListener("message", (event) => {
    if (event.data !== "pong") received.push(JSON.parse(String(event.data)));
  });
  return { socket, opened, received };
}

describe("live updates", () => {
  it("tells the seller about a new message the moment it is sent", async () => {
    const seller = await person("Seller");
    const buyer = await person("Buyer");
    const listing = (
      await seller.client.call("POST", "/market/listings", {
        category: "part",
        title: "Live test part",
        partType: "other",
        condition: "used",
        price: 10,
        currency: "JOD",
        city: "Amman",
      })
    ).body as { id: string };

    const live = connect(seller.client);
    await live.opened;
    const conversation = (
      await buyer.client.call("POST", `/market/listings/${listing.id}/messages`, { body: "Hi" })
    ).body as { id: string };

    const signal = await eventually(async () => live.received[0]);
    expect(signal).toEqual({ type: "message", conversationId: conversation.id });
    live.socket.close();
  });

  it("tells a person about a new alert", async () => {
    const author = await person("Author");
    const fan = await person("Fan");
    const live = connect(author.client);
    await live.opened;

    await fan.client.call("PUT", `/people/id/${author.id}/follow`);

    expect(await eventually(async () => live.received[0])).toEqual({ type: "alert" });
    live.socket.close();
  });

  it("answers ping so the connection stays open", async () => {
    const someone = await person("Pinger");
    const live = connect(someone.client);
    await live.opened;
    const pong = new Promise((resolve) => live.socket.addEventListener("message", (e) => resolve(e.data)));
    live.socket.send("ping");
    expect(await pong).toBe("pong");
    live.socket.close();
  });

  it("refuses other websites and people who are not signed in", async () => {
    const someone = await person("Guarded");
    await expect(connect(someone.client, "https://evil.example").opened).rejects.toThrow();
    await expect(connect(new Client()).opened).rejects.toThrow();
  });
});
