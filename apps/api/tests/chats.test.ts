import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

async function person(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  const id = res.body.id as string;
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id };
}

async function send(client: Client, chatId: string, parts: Record<string, string | Blob>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(parts)) form.append(key, value);
  const res = await fetch(`${BASE}/chats/${chatId}/messages`, {
    method: "POST",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
    body: form,
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as Record<string, unknown> };
}

type Chat = { id: string; status: string; needsAnswer: boolean; unread: boolean };
const box = async (client: Client, which: "inbox" | "requests") =>
  ((await client.call("GET", `/chats?box=${which}`)).body as { chats: Chat[] }).chats;

describe("private messages", () => {
  it("opens straight away when the other person follows you", async () => {
    const sara = await person("Sara Chat");
    const omar = await person("Omar Chat");
    await eventually(async () =>
      (await omar.client.call("PUT", `/people/id/${sara.id}/follow`)).status === 200 ? true : undefined,
    );
    const chat = (await sara.client.call("POST", "/chats", { to: omar.id })).body as Chat;
    expect(chat.status).toBe("open");
    expect((await send(sara.client, chat.id, { body: "Hi Omar" })).status).toBe(201);
    const inbox = await box(omar.client, "inbox");
    expect(inbox.find((c) => c.id === chat.id)?.unread).toBe(true);
  });

  it("goes to Requests from a stranger; replying accepts; declining closes it", async () => {
    const lina = await person("Lina Chat");
    const stranger = await person("Stranger Chat");
    const chat = (await stranger.client.call("POST", "/chats", { to: lina.id })).body as Chat;
    expect(chat.status).toBe("request");
    await send(stranger.client, chat.id, { body: "Is your car for sale?" });
    expect((await box(lina.client, "requests")).map((c) => c.id)).toContain(chat.id);
    expect((await box(lina.client, "inbox")).map((c) => c.id)).not.toContain(chat.id);

    expect((await send(lina.client, chat.id, { body: "No, sorry" })).status).toBe(201);
    expect((await box(lina.client, "inbox")).find((c) => c.id === chat.id)?.status).toBe("open");

    const pest = await person("Pest Chat");
    const second = (await pest.client.call("POST", "/chats", { to: lina.id })).body as Chat;
    await send(pest.client, second.id, { body: "hello?" });
    expect((await lina.client.call("POST", `/chats/${second.id}/decline`)).status).toBe(204);
    expect((await send(pest.client, second.id, { body: "hello??" })).status).toBe(403);
  });

  it("keeps chats and their files private, and refuses fake voice notes and blocked people", async () => {
    const a = await person("Alpha Chat");
    const b = await person("Beta Chat");
    const outsider = await person("Outsider Chat");
    const chat = (await a.client.call("POST", "/chats", { to: b.id })).body as Chat;
    expect((await outsider.client.call("GET", `/chats/${chat.id}`)).status).toBe(404);

    const notAudio = new Blob([new Uint8Array([60, 104, 116, 109, 108, 62])], { type: "audio/webm" });
    expect((await send(a.client, chat.id, { voice: notAudio, voiceMs: "3000" })).status).toBe(400);

    const webm = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0])], { type: "audio/webm" });
    const sent = await send(a.client, chat.id, { voice: webm, voiceMs: "3000" });
    expect(sent.status).toBe(201);
    const url = (sent.body.media as { url: string }[])[0]!.url.replace("/api/v1", "");
    const media = (client: Client) => fetch(`${BASE}${url}`, { headers: { Cookie: client.cookie } });
    const mine = await media(b.client);
    expect(mine.status).toBe(200);
    expect(mine.headers.get("Content-Type")).toBe("audio/webm");
    expect((await media(outsider.client)).status).toBe(404);

    await eventually(async () =>
      (await b.client.call("PUT", `/people/id/${a.id}/block`)).status === 200 ? true : undefined,
    );
    expect((await send(a.client, chat.id, { body: "still there?" })).status).toBe(403);
    expect((await a.client.call("POST", "/chats", { to: b.id })).status).toBe(403);
  });
});
