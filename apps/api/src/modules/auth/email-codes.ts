import type { Env } from "../../env";
import { sha256Hex } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { sendMail } from "../../lib/mail";
import { DAY_MS } from "../../lib/time";
import { codeExists, countCodeAttempt, dropCode, upsertCode, type CodePurpose } from "./repository";
import { pepperOf } from "./service";

/** Confirm a new account's email, or reset a forgotten password. See ADR 0015. */
export type { CodePurpose };

export const CODE_TTL_MS = 10 * 60_000;
/** A new code can be asked for once a minute… */
export const RESEND_AFTER_MS = 60_000;
/** …and at most this many times an hour. */
const MAX_SENDS_PER_HOUR = 5;
/** Wrong guesses allowed for one code; then a new code is needed. */
export const MAX_ATTEMPTS = 5;
const HOUR_MS = DAY_MS / 24;

/** Local development has no email: the code is always this, so tests can type it. */
export const DEVELOPMENT_CODE = "123456";

type Language = "en" | "ar";

function newCode(env: Env): string {
  if (env.APP_ENV === "development" && !env.EMAIL) return DEVELOPMENT_CODE;
  // Uniform over 000000–999999: skip the few values that would favour low codes.
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  for (;;) {
    const value = crypto.getRandomValues(new Uint32Array(1))[0]!;
    if (value < limit) return String(value % 1_000_000).padStart(6, "0");
  }
}

async function codeHash(env: Env, accountId: string, purpose: CodePurpose, code: string) {
  return sha256Hex(`${purpose}:${accountId}:${code}:${pepperOf(env)}`);
}

/** Picks the email's language from the browser's Accept-Language header. */
export function languageOf(acceptLanguage: string | undefined): Language {
  return acceptLanguage?.trim().toLowerCase().startsWith("ar") ? "ar" : "en";
}

/**
 * Makes a new code and emails it. Returns false, without sending, when the last code is
 * less than a minute old or 5 codes were already sent this hour. The check and the save
 * are one statement, so two requests at once cannot both send.
 */
export async function issueCode(
  env: Env,
  account: { id: string; email: string },
  purpose: CodePurpose,
  language: Language,
): Promise<boolean> {
  const now = Date.now();
  const code = newCode(env);
  const nowText = new Date(now).toISOString();
  const hourAgo = new Date(now - HOUR_MS).toISOString();
  const saved = await upsertCode(env, {
    accountId: account.id,
    purpose,
    codeHash: await codeHash(env, account.id, purpose, code),
    now: nowText,
    expiresAt: new Date(now + CODE_TTL_MS).toISOString(),
    hourAgo,
    resendBefore: new Date(now - RESEND_AFTER_MS).toISOString(),
    maxSends: MAX_SENDS_PER_HOUR,
  });
  if (!saved) return false;

  try {
    await sendMail(env, { to: account.email, ...codeEmail(code, purpose, language) });
  } catch (error) {
    // Not sent: drop the code so the person can ask again at once instead of waiting.
    await dropCode(env, account.id, purpose, nowText);
    throw error;
  }
  return true;
}

/**
 * Checks a typed code. Each try counts, even a right one, so a code can be guessed at most
 * 5 times. A right code is not deleted here: the caller deletes it in the same batch as the
 * change it allows, so the code and the change succeed or fail together.
 */
export async function checkCode(env: Env, accountId: string, purpose: CodePurpose, code: string) {
  const row = await countCodeAttempt(env, accountId, purpose, MAX_ATTEMPTS);
  if (!row) {
    const used = await codeExists(env, accountId, purpose);
    throw ApiError.validation({ code: used ? "code.tooMany" : "code.expired" });
  }
  if (Date.parse(row.expires_at) <= Date.now()) throw ApiError.validation({ code: "code.expired" });
  if ((await codeHash(env, accountId, purpose, code)) !== row.code_hash) {
    throw ApiError.validation({ code: "code.wrong" });
  }
}

const COPY = {
  en: {
    verify: {
      subject: (code: string) => `${code} is your Revo code`,
      line: "Use this code to confirm your email on Revo:",
    },
    reset: {
      subject: (code: string) => `${code} is your Revo password reset code`,
      line: "Use this code to choose a new password on Revo:",
    },
    delete: {
      subject: (code: string) => `${code} is your code to delete your Revo account`,
      line: "Use this code to delete your Revo account. It will be removed for good after 30 days; signing in before then cancels it:",
    },
    expires: "It works for 10 minutes.",
    ignore: "If you didn't ask for this, you can ignore this email.",
  },
  ar: {
    verify: {
      subject: (code: string) => `رمزك في Revo هو ${code}`,
      line: "استخدم هذا الرمز لتأكيد بريدك الإلكتروني في Revo:",
    },
    reset: {
      subject: (code: string) => `رمز تغيير كلمة المرور في Revo هو ${code}`,
      line: "استخدم هذا الرمز لاختيار كلمة مرور جديدة في Revo:",
    },
    delete: {
      subject: (code: string) => `رمز حذف حسابك في Revo هو ${code}`,
      line: "استخدم هذا الرمز لحذف حسابك في Revo. سيُحذف نهائياً بعد 30 يوماً، وتسجيل الدخول قبل ذلك يلغي الحذف:",
    },
    expires: "يعمل الرمز لمدة 10 دقائق.",
    ignore: "إذا لم تطلب هذا، يمكنك تجاهل هذه الرسالة.",
  },
} as const;

/** A short, plain email in the person's language. */
export function codeEmail(code: string, purpose: CodePurpose, language: Language) {
  const copy = COPY[language];
  const dir = language === "ar" ? "rtl" : "ltr";
  const text = `${copy[purpose].line}\n\n${code}\n\n${copy.expires}\n${copy.ignore}\n\nRevo`;
  const html = `<!doctype html><html lang="${language}" dir="${dir}"><body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#18181b">
<div style="max-width:440px;margin:0 auto;background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 20px;font-weight:800;letter-spacing:.12em">REVO</p>
<p style="margin:0 0 16px;font-size:16px;line-height:1.5">${copy[purpose].line}</p>
<p dir="ltr" style="margin:0 0 16px;font-size:32px;font-weight:700;letter-spacing:.3em;text-align:center">${code}</p>
<p style="margin:0 0 8px;font-size:14px;color:#52525b">${copy.expires}</p>
<p style="margin:0;font-size:14px;color:#52525b">${copy.ignore}</p>
</div></body></html>`;
  return { subject: copy[purpose].subject(code), text, html };
}
