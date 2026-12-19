import type { Env } from "../env";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Sends one email through Cloudflare Email Service (the EMAIL binding, no API key).
 * Local development has no binding: the email is only logged. Staging and production
 * fail closed, so a missing binding is an error, never a silently lost email.
 */
export async function sendMail(env: Env, mail: Mail): Promise<void> {
  if (!env.EMAIL) {
    if (env.APP_ENV === "development") {
      console.log(`[mail] to=${mail.to} subject=${JSON.stringify(mail.subject)}`);
      return;
    }
    throw new Error("The EMAIL binding is not configured");
  }
  if (!env.EMAIL_FROM) throw new Error("EMAIL_FROM is not configured");
  await env.EMAIL.send({
    from: { name: "Revo", email: env.EMAIL_FROM },
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
  });
}
