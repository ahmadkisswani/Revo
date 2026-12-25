/**
 * Rate limits for shared links (ADR 0073). People are limited by address on PUBLIC_LIMITER (the
 * page and its API call share one key, so one view counts as two of the per-minute allowance).
 * Link-preview bots (WhatsApp, X, Facebook…) come from many addresses at once when a link goes
 * round a group, so they get their own limiter and key per bot and address.
 */
const PREVIEW_BOTS = [
  "whatsapp",
  "facebookexternalhit",
  "twitterbot",
  "telegrambot",
  "slackbot",
  "discordbot",
  "linkedinbot",
] as const;

/** The link-preview bot a User-Agent belongs to, or null. */
export function previewBotOf(userAgent: string | null | undefined): string | null {
  const ua = (userAgent ?? "").toLowerCase();
  // The name that comes first wins ("TelegramBot (like TwitterBot)" is Telegram).
  let found: string | null = null;
  let at = Infinity;
  for (const bot of PREVIEW_BOTS) {
    const index = ua.indexOf(bot);
    if (index >= 0 && index < at) [found, at] = [bot, index];
  }
  return found;
}

export function publicLimit(request: Request): {
  limiter: "PUBLIC_LIMITER" | "PREVIEW_LIMITER";
  key: string;
} {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  const bot = previewBotOf(request.headers.get("user-agent"));
  return bot
    ? { limiter: "PREVIEW_LIMITER", key: `preview:${bot}:${ip}` }
    : { limiter: "PUBLIC_LIMITER", key: `public:ip:${ip}` };
}
