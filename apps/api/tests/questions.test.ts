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
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id: res.body.id as string };
}

async function ask(client: Client, body: string, topic?: string) {
  const form = new FormData();
  form.set("body", body);
  form.set("question", "1");
  if (topic) form.set("topic", topic);
  const res = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
    body: form,
  });
  return {
    status: res.status,
    body: (await res.json()) as {
      id: string;
      question: boolean;
      topic: string | null;
      answerId: string | null;
    },
  };
}

type Page = { items: { id: string; question: boolean; answerId: string | null }[] };

describe("ask the community", () => {
  it("asks, answers and marks the best answer", async () => {
    const asker = await person("Sami");
    const helper = await person("Nour");
    const topic = `Make${Date.now()}`;

    expect((await ask(asker.client, "why?")).status).toBe(400); // too short to be a clear question
    const q = await ask(asker.client, "Why does my E46 idle rough when cold?", topic);
    expect(q.status).toBe(201);
    expect(q.body).toMatchObject({ question: true, topic, answerId: null });

    // Listed with questions, by make, and as unanswered.
    const byTopic = (await helper.client.call("GET", `/posts/questions?topic=${topic.toLowerCase()}`))
      .body as Page;
    expect(byTopic.items.map((p) => p.id)).toEqual([q.body.id]);
    const open = (await helper.client.call("GET", `/posts/questions?filter=unanswered&topic=${topic}`))
      .body as Page;
    expect(open.items).toHaveLength(1);

    const own = (
      await asker.client.call("POST", `/posts/${q.body.id}/comments`, { body: "Bumping my own question" })
    ).body as { id: string };
    const answer = (
      await helper.client.call("POST", `/posts/${q.body.id}/comments`, {
        body: "Check the coolant temp sensor first",
      })
    ).body as { id: string };
    const reply = (
      await asker.client.call("POST", `/posts/${q.body.id}/comments`, {
        body: "Thanks, will do",
        parentId: answer.id,
      })
    ).body as { id: string };

    // Let the reply's notification land first, so it can't arrive after (and hide) the best-answer one.
    await eventually(async () => {
      const body = (await helper.client.call("GET", "/push/latest")).body as {
        latest: { kind: string } | null;
      };
      return body.latest?.kind === "reply" ? true : undefined;
    });

    // Only the person who asked; not their own answer; not a reply.
    expect(
      (await helper.client.call("PUT", `/posts/${q.body.id}/answer`, { commentId: answer.id })).status,
    ).toBe(404);
    expect((await asker.client.call("PUT", `/posts/${q.body.id}/answer`, { commentId: own.id })).status).toBe(
      400,
    );
    expect(
      (await asker.client.call("PUT", `/posts/${q.body.id}/answer`, { commentId: reply.id })).status,
    ).toBe(400);
    expect(
      (await asker.client.call("PUT", `/posts/${q.body.id}/answer`, { commentId: answer.id })).status,
    ).toBe(204);

    expect((await helper.client.call("GET", `/posts/${q.body.id}`)).body).toMatchObject({
      answerId: answer.id,
    });
    const comments = (await helper.client.call("GET", `/posts/${q.body.id}/comments`)).body as {
      items: { id: string; best?: boolean }[];
    };
    expect(comments.items[0]).toMatchObject({ id: answer.id, best: true });
    const stillOpen = (await helper.client.call("GET", `/posts/questions?filter=unanswered&topic=${topic}`))
      .body as Page;
    expect(stillOpen.items).toHaveLength(0);

    // The helper's phone hears about it.
    const latest = await eventually(async () => {
      const body = (await helper.client.call("GET", "/push/latest")).body as {
        latest: { kind: string; actor: string } | null;
      };
      return body.latest?.kind === "best_answer" ? body.latest : undefined;
    });
    expect(latest.actor).toBe("Sami");

    // Deleting the best answer makes the question open again.
    expect((await helper.client.call("DELETE", `/posts/${q.body.id}/comments/${answer.id}`)).status).toBe(
      204,
    );
    expect((await asker.client.call("GET", `/posts/${q.body.id}`)).body).toMatchObject({ answerId: null });
  });

  it("keeps normal posts out of the questions list", async () => {
    const someone = await person("Rana");
    const res = await someone.client.call("POST", "/posts", { body: "Just washed the car" });
    const list = (await someone.client.call("GET", "/posts/questions")).body as Page;
    expect(list.items.every((p) => p.question)).toBe(true);
    expect(list.items.some((p) => p.id === res.body.id)).toBe(false);
  });
});
