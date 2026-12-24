/**
 * "One detail is needed first" (ADR 0039): when the server answers details_needed, the shared
 * request function asks here, the birth-year sheet answers, and the request is sent again.
 */
type Listener = (ask: { resolve: (saved: boolean) => void } | null) => void;
let listener: Listener | null = null;
let pending: Promise<boolean> | null = null;

/** Shows the sheet (once, even if several requests need it) and resolves true when saved. */
export function askBirthYear(): Promise<boolean> {
  if (!listener) return Promise.resolve(false);
  pending ??= new Promise<boolean>((resolve) =>
    listener?.({
      resolve: (saved) => {
        pending = null;
        listener?.(null);
        resolve(saved);
      },
    }),
  );
  return pending;
}

export function onAskBirthYear(next: Listener) {
  listener = next;
  return () => {
    if (listener === next) listener = null;
  };
}
