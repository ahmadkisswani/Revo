/**
 * D1 errors that are worth one more try: D1 itself was briefly unavailable, so the same query
 * will likely work a moment later. The list is the "Retry the operation" rows of
 * https://developers.cloudflare.com/d1/observability/debug-d1/, plus "overloaded" (ADR 0064).
 *
 * Left out on purpose: timeouts and CPU-limit resets (the query is too big and would fail again),
 * a client disconnect, and the free-tier write limit. Only retry work that is safe to repeat.
 */
const TRANSIENT_D1_ERRORS = [
  "Network connection lost",
  "D1 DB reset because its code was updated",
  "Internal error while starting up D1 DB storage caused object to be reset",
  "Internal error in D1 DB storage caused object to be reset",
  "Cannot resolve D1 DB due to transient issue on remote node",
  "Replica disconnected from primary",
  "D1 DB is overloaded",
];

export const isTransientD1Error = (error: unknown): boolean => {
  if (error === undefined || error === null) return false;
  const message = String(error).toLowerCase();
  return TRANSIENT_D1_ERRORS.some((text) => message.includes(text.toLowerCase()));
};
