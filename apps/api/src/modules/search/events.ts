import type { SearchChanged, SearchKind } from "../../events";
import { newId } from "../../lib/crypto";
import { nowIso } from "../../lib/time";

/** "This changed, look again": saved in the same transaction as the change (ADR 0017). */
export function searchChanged(kind: SearchKind, id: string): SearchChanged {
  return { id: newId(), type: "search.changed", version: 1, occurredAt: nowIso(), data: { kind, id } };
}
