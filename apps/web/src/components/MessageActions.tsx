import { CHAT_REACTIONS } from "@revo/contracts";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";

/**
 * Long-press menu on a chat message (ADR 0037): quick reactions on top, then Copy, Unsend (your
 * own) or Report (theirs).
 */
export function MessageActions({
  mine,
  text,
  myReaction,
  onReact,
  onUnsend,
  onReport,
  onClose,
}: {
  mine: boolean;
  text: string;
  myReaction: string | null;
  onReact: (emoji: string | null) => void;
  onUnsend: () => void;
  onReport: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  useEffect(() => {
    const escape = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);
  const act = (fn: () => void) => () => (fn(), onClose());
  return createPortal(
    <div className="sheet msg-actions" role="dialog" aria-modal="true" aria-label={t("msg.actions")}>
      <button type="button" className="sheet__backdrop" aria-hidden="true" tabIndex={-1} onClick={onClose} />
      <div className="msg-actions__panel">
        <div className="msg-actions__reactions" role="group" aria-label={t("msg.react")}>
          {CHAT_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-pressed={myReaction === emoji}
              aria-label={emoji}
              onClick={act(() => onReact(myReaction === emoji ? null : emoji))}
            >
              {emoji}
            </button>
          ))}
        </div>
        <ul className="msg-actions__list">
          {text && (
            <li>
              <button
                type="button"
                onClick={act(() => void navigator.clipboard?.writeText(text).catch(() => undefined))}
              >
                {t("msg.copy")}
              </button>
            </li>
          )}
          {mine ? (
            <li>
              <button type="button" className="is-danger" onClick={act(onUnsend)}>
                {t("msg.unsend")}
              </button>
            </li>
          ) : (
            <li>
              <button type="button" className="is-danger" onClick={act(onReport)}>
                {t("report.report")}
              </button>
            </li>
          )}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

/** Press and hold (or right-click on a computer) to open the menu; a scroll cancels it. */
export function longPress(open: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => clearTimeout(timer);
  return {
    onPointerDown: () => {
      cancel();
      timer = setTimeout(open, 450);
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu: (event: { preventDefault: () => void }) => {
      event.preventDefault();
      cancel();
      open();
    },
  };
}
