import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";

export type PeekAction = {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  /** Ask once more ("Tap again to …") before doing it, for things that can't be undone. */
  confirm?: string;
};

/**
 * Press-and-hold menu for posts and Market listings, like the long press on a phone's home screen
 * (ADR 0041): a small vibration, the page dims, the item lifts out as a preview in the middle, and
 * a short list of actions sits under it. Tap outside, Escape or the back gesture closes it.
 */
export function PeekMenu({
  preview,
  actions,
  onClose,
}: {
  preview: ReactNode;
  actions: PeekAction[];
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState<number | null>(null);
  const closed = useRef(false);

  useEffect(() => {
    navigator.vibrate?.(10);
    // The back gesture closes the menu, not the page.
    history.pushState({ revoPeek: true }, "");
    const onBack = () => {
      closed.current = true;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("popstate", onBack);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("popstate", onBack);
      document.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Takes back the history step, then runs `after` once that is done, so a page change sticks. */
  function close(after?: () => void) {
    if (closed.current) return;
    closed.current = true;
    if (history.state?.revoPeek) {
      if (after) window.addEventListener("popstate", () => setTimeout(after), { once: true });
      history.back();
    } else after?.();
    onClose();
  }

  return createPortal(
    <div className="peek" role="dialog" aria-modal="true" aria-label={t("peek.actions")}>
      <button type="button" className="peek__backdrop" aria-label={t("app.close")} onClick={() => close()} />
      <div className="peek__body">
        <div className="peek__preview" aria-hidden="true">
          {preview}
        </div>
        <ul className="peek__list">
          {actions.map((action, i) => (
            <li key={action.label}>
              <button
                type="button"
                className={action.danger ? "is-danger" : undefined}
                onClick={() => {
                  if (action.confirm && confirming !== i) return setConfirming(i);
                  close(action.onSelect);
                }}
              >
                {confirming === i ? action.confirm : action.label}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Hold for 450 ms (or right-click on a computer) to open; moving the finger (a scroll) cancels.
 * The tap that ends a long press doesn't open the link under it.
 */
export function usePeek() {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const start = useRef({ x: 0, y: 0 });
  const fired = useRef(false);
  const cancel = () => clearTimeout(timer.current);
  useEffect(() => cancel, []);
  const handlers = {
    onPointerDown: (event: { clientX: number; clientY: number; pointerType: string }) => {
      if (event.pointerType === "mouse") return;
      fired.current = false;
      start.current = { x: event.clientX, y: event.clientY };
      cancel();
      timer.current = setTimeout(() => {
        fired.current = true;
        setOpen(true);
      }, 450);
    },
    onPointerMove: (event: { clientX: number; clientY: number }) => {
      if (Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 10) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onContextMenu: (event: { preventDefault: () => void }) => {
      event.preventDefault();
      cancel();
      fired.current = true;
      setOpen(true);
    },
    onClickCapture: (event: { preventDefault: () => void; stopPropagation: () => void }) => {
      if (!fired.current) return;
      fired.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  };
  return { open, close: () => setOpen(false), handlers };
}
