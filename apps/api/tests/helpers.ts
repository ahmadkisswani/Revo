import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";

export const BASE = `http://127.0.0.1:${process.env.REVO_TEST_PORT ?? 8799}/api/v1`;

/** A tiny client that keeps the session cookie, like a browser would. */
export class Client {
  private jar = new Map<string, string>();

  /** The Cookie header a browser would send. */
  get cookie() {
    return [...this.jar].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await fetch(`${BASE}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(method !== "GET" ? { [CLIENT_HEADER]: CLIENT_HEADER_VALUE } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    for (const header of response.headers.getSetCookie()) {
      const pair = header.split(";")[0]!;
      const index = pair.indexOf("=");
      const [name, value] = [pair.slice(0, index), pair.slice(index + 1)];
      if (value) this.jar.set(name, value);
      else this.jar.delete(name);
    }
    const text = await response.text();
    return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
  }
}

let counter = 0;
export function uniqueEmail() {
  counter += 1;
  return `driver${Date.now()}${counter}@example.com`;
}

export async function eventually<T>(fn: () => Promise<T | undefined>, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error("Condition not met in time");
}
