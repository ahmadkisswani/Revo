/** Keyset pagination: a cursor is the (created_at, id) of the last row seen, opaque to clients. */
export const encodeCursor = (row: { created_at: string; id: string }) => btoa(`${row.created_at}|${row.id}`);

export function decodeCursor(cursor: string | undefined): { createdAt: string; id: string } | null {
  if (!cursor) return null;
  try {
    const [createdAt, id] = atob(cursor).split("|");
    return createdAt && id ? { createdAt, id } : null;
  } catch {
    return null;
  }
}
