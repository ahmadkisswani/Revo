export function isHttpsOrigin(value: string): boolean;
export function isEmail(value: string): boolean;
export function applyChanges<T extends Record<string, Record<string, string>>>(
  site: T,
  env: string,
  changes: Partial<Record<string, string | undefined>>,
): T;
