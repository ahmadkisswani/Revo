export const SESSION_COOKIE = "revo_session";

export interface CookieOptions {
  maxAgeSeconds: number;
  secure: boolean;
}

export function serializeSessionCookie(value: string, options: CookieOptions): string {
  const parts = [
    `${SESSION_COOKIE}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${options.maxAgeSeconds}`,
  ];
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie(secure: boolean): string {
  return serializeSessionCookie("", { maxAgeSeconds: 0, secure });
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
}

/** Short-lived, single-purpose cookie that ties a passkey ceremony to its stored challenge. */
export const PASSKEY_COOKIE = "revo_passkey";

export function serializePasskeyCookie(value: string, maxAgeSeconds: number, secure: boolean): string {
  const parts = [
    `${PASSKEY_COOKIE}=${value}`,
    "Path=/api/v1/auth/passkeys",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}
