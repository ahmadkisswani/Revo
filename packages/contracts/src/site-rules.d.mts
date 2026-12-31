export function isHttpsOrigin(value: string): boolean;
export function isEmail(value: string): boolean;
export function isCompanyName(value: string): boolean;
export const SITE_RULES: Record<
  "companyName" | "contactEmail" | "publicOrigin" | "apiOrigin",
  { check: (value: string) => boolean; what: string }
>;
