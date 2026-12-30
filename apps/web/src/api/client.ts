import { askBirthYear } from "../lib/askDetails";
import { reportNetworkFailure, reportNetworkOk } from "../lib/network";
import {
  CLIENT_HEADER,
  CLIENT_HEADER_VALUE,
  TAB_HEADER,
  TIME_ZONE_HEADER,
  type ApiProblem,
} from "@revo/contracts";

/**
 * This window's id, sent with every change and with the live connection, so the server's "you
 * changed something" signal goes to your other windows and devices, not back to this one.
 */
export const TAB_ID = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) =>
  b.toString(16).padStart(2, "0"),
).join("");

/** The phone's or computer's time zone, sent on every request: the server counts days in it (ADR 0055). */
function timeZone(): Record<string, string> {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone ? { [TIME_ZONE_HEADER]: zone } : {};
  } catch {
    return {};
  }
}

/** An API error with the server's plain-language message and per-field errors. */
export class ApiRequestError extends Error {
  constructor(readonly problem: ApiProblem) {
    super(problem.detail ?? problem.title);
  }
  get status() {
    return this.problem.status;
  }
  get fields(): Record<string, string> {
    return this.problem.fields ?? {};
  }
}

const OFFLINE: ApiProblem = {
  type: "about:blank",
  title: "No connection",
  status: 0,
  code: "internal",
  detail: "You seem to be offline. Check your connection and try again.",
};

export async function api<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
  retried = false,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        ...timeZone(),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(method !== "GET" ? { [CLIENT_HEADER]: CLIENT_HEADER_VALUE, [TAB_HEADER]: TAB_ID } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      // Never hang on a weak network: give up and show "try again" instead.
      signal: AbortSignal.timeout(method === "GET" ? 15_000 : 30_000),
    });
  } catch {
    reportNetworkFailure();
    throw new ApiRequestError(OFFLINE);
  }
  reportNetworkOk();

  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  // Selling or messaging someone new needs a birth year first (ADR 0039): ask, then send again.
  if (response.status === 428 && !retried && (data as ApiProblem | null)?.fields?.birthYear) {
    if (await askBirthYear()) return api<T>(method, path, body, true);
  }
  if (!response.ok) {
    throw new ApiRequestError(
      data && typeof data === "object" && "code" in data
        ? (data as ApiProblem)
        : { ...OFFLINE, status: response.status, detail: "Something went wrong. Please try again." },
    );
  }
  return data as T;
}

/**
 * Sends a file as the raw request body (a photo, already resized and without location data), or
 * a form, with the app's client header. Errors come back as ApiRequestError, like `api`.
 * The one place the web app uploads (ADR 0052).
 */
export async function upload<T>(
  method: "POST" | "PUT",
  path: string,
  body: Blob | FormData,
  /** Give up after this long (a voice note on a weak network); no limit by default. */
  timeoutMs?: number,
  extraHeaders: Record<string, string> = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      credentials: "same-origin",
      headers: {
        [CLIENT_HEADER]: CLIENT_HEADER_VALUE,
        [TAB_HEADER]: TAB_ID,
        // A form sets its own type (with the boundary); a file says what it is.
        ...(body instanceof Blob ? { "Content-Type": body.type || "image/jpeg" } : {}),
        ...extraHeaders,
      },
      body,
      ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
    });
  } catch {
    throw new ApiRequestError({ type: "about:blank", title: "No connection", status: 0, code: "internal" });
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiRequestError(data as ApiProblem);
  return data as T;
}
