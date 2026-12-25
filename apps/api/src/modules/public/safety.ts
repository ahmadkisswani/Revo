/**
 * Whether an account is suspended or banned, failing closed: if the moderation service can't
 * answer, the owner counts as suspended, so the visitor gets "not available" (never a 500 and
 * never content that might be from a banned account).
 */
export async function suspendedSafely(check: () => Promise<string | null>): Promise<boolean> {
  try {
    return !!(await check());
  } catch {
    return true;
  }
}
