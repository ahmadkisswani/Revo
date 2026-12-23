import { describe, expect, it } from "vitest";
import { Client, eventually, uniqueEmail } from "./helpers";

async function person(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id: res.body.id as string, username: res.body.username as string };
}

describe("@mention search (fast prefix lookup)", () => {
  it("finds people by the start of their name, any case, or their username", async () => {
    const tag = Math.random().toString(36).slice(2, 7);
    const zayd = await person(`Zq${tag} Haddad`);
    const me = await person("Searcher");
    const ids = async (q: string) =>
      (
        (await me.client.call("GET", `/people/search?q=${encodeURIComponent(q)}`)).body as { id: string }[]
      ).map((p) => p.id);
    expect(await ids(`zq${tag}`)).toContain(zayd.id);
    expect(await ids(`ZQ${tag.toUpperCase()}`)).toContain(zayd.id);
    expect(await ids(`@${zayd.username}`)).toContain(zayd.id);
    expect(await ids(`q${tag}`)).not.toContain(zayd.id); // only the start matches
    expect(await ids("%")).toEqual([]); // wildcards are plain letters
  });
});
