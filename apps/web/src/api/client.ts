import { reportNetworkFailure, reportNetworkOk } from "../lib/network";
import { CLIENT_HEADER, CLIENT_HEADER_VALUE, type ApiProblem } from "@revo/contracts";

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
) {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(method !== "GET" ? { [CLIENT_HEADER]: CLIENT_HEADER_VALUE } : {}),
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
  if (!response.ok) {
    throw new ApiRequestError(
      data && typeof data === "object" && "code" in data
        ? (data as ApiProblem)
        : { ...OFFLINE, status: response.status, detail: "Something went wrong. Please try again." },
    );
  }
  return data as T;
}
