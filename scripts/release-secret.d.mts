export function readProductionConfig(text: string, binding: string): { worker: string; databaseId: string };
export function decideSecret(o: {
  accountId: string;
  token: string;
  worker: string;
  databaseId: string;
  secret: string;
  tables: string[];
  fetch: (url: string, init?: { body?: string }) => Promise<{ status: number; json(): Promise<unknown> }>;
}): Promise<"present" | "create">;
