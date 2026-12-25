import { describe, expect, it } from "vitest";
import { previewBotOf, publicLimit } from "../src/modules/public/limit";
import { suspendedSafely } from "../src/modules/public/safety";

/** Rate limits for shared links (ADR 0073): people by address, link-preview bots on their own. */
describe("public links limits", () => {
  const request = (ua: string, ip = "203.0.113.7") =>
    new Request("https://revo.app/posts/x", { headers: { "user-agent": ua, "cf-connecting-ip": ip } });

  it("knows the link-preview bots", () => {
    for (const [ua, bot] of [
      ["WhatsApp/2.23.20.0 A", "whatsapp"],
      ["facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)", "facebookexternalhit"],
      ["Twitterbot/1.0", "twitterbot"],
      ["TelegramBot (like TwitterBot)", "telegrambot"],
      ["Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)", "slackbot"],
      ["Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)", "discordbot"],
      ["LinkedInBot/1.0 (compatible; Mozilla/5.0)", "linkedinbot"],
    ])
      expect(previewBotOf(ua), ua).toBe(bot);
    expect(previewBotOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1")).toBeNull();
  });

  it("puts people on the public limiter by address, and bots on their own limiter", () => {
    expect(publicLimit(request("Mozilla/5.0 Safari"))).toEqual({
      limiter: "PUBLIC_LIMITER",
      key: "public:ip:203.0.113.7",
    });
    expect(publicLimit(request("WhatsApp/2.23"))).toEqual({
      limiter: "PREVIEW_LIMITER",
      key: "preview:whatsapp:203.0.113.7",
    });
  });
});

describe("the suspension check never fails open or crashes", () => {
  it("treats a moderation error as suspended (so: not available, never a 500)", async () => {
    expect(await suspendedSafely(async () => null)).toBe(false);
    expect(await suspendedSafely(async () => "2099-01-01T00:00:00.000Z")).toBe(true);
    expect(await suspendedSafely(async () => Promise.reject(new Error("moderation down")))).toBe(true);
  });
});
