import { CHAT_REACTIONS } from "@revo/contracts";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";

const EDGE = 12;
const GAP = 8;

/**
 * Long-press menu on a chat message (ADR 0037), placed at the message itself: the message stays
 * where it was, lifted above a dimmed chat; the reactions sit just above it and the actions just
 * below. Near the top or bottom of the screen, the three move together to stay in view.
 */
export function MessageActions({
  anchor,
  preview,
  mine,
  text,
  myReaction,
  onReact,
  onUnsend,
  onReport,
  onClose,
}: {
  anchor: DOMRect;
  preview: ReactNode;
  mine: boolean;
  text: string;
  myReaction: string | null;
  onReact: (emoji: string | null) => void;
  onUnsend: () => void;
  onReport: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const bar = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [shift, setShift] = useState(0);
  const [x, setX] = useState<{ bar: number; list: number } | null>(null);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", escape);
    navigator.vibrate?.(10);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);

  // Keep all three on screen: move them up or down together if they would spill over an edge.
  useLayoutEffect(() => {
    const barH = bar.current?.offsetHeight ?? 56;
    const listH = list.current?.offsetHeight ?? 110;
    const top = anchor.top - GAP - barH;
    const bottom = anchor.bottom + GAP + listH;
    const room = window.innerHeight - EDGE;
    if (bottom > room) setShift(-(bottom - room));
    else if (top < EDGE) setShift(EDGE - top);
    else setShift(0);
    // Line up with the message's outer edge (works in both reading directions), inside the screen.
    const onRight = anchor.left + anchor.width / 2 > window.innerWidth / 2;
    const place = (w: number) => {
      const want = onRight ? anchor.right - w : anchor.left;
      return Math.min(Math.max(EDGE, want), window.innerWidth - EDGE - w);
    };
    setX({ bar: place(bar.current?.offsetWidth ?? 0), list: place(list.current?.offsetWidth ?? 0) });
  }, [anchor]);

  const act = (fn: () => void) => () => (fn(), onClose());

  return createPortal(
    <div className="msg-actions" role="dialog" aria-modal="true" aria-label={t("msg.actions")}>
      <button type="button" className="msg-actions__backdrop" aria-label={t("app.close")} onClick={onClose} />
      <div
        ref={bar}
        className="msg-actions__reactions"
        role="group"
        aria-label={t("msg.react")}
        style={{
          left: x?.bar ?? 0,
          visibility: x ? undefined : "hidden",
          bottom: window.innerHeight - (anchor.top + shift) + GAP,
        }}
      >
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
      <div
        className={`msg-actions__preview${mine ? " msg--mine" : ""}`}
        style={{ top: anchor.top + shift, left: anchor.left, width: anchor.width }}
        aria-hidden="true"
      >
        {preview}
      </div>
      <ul
        ref={list}
        className="msg-actions__list"
        style={{ left: x?.list ?? 0, visibility: x ? undefined : "hidden", top: anchor.bottom + shift + GAP }}
      >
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
    </div>,
    document.body,
  );
}

/**
 * Press and hold (or right-click on a computer) to open the menu at the message. Moving the
 * finger (a scroll) cancels it.
 */
export function longPress(open: (where: DOMRect) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let startY = 0;
  const cancel = () => clearTimeout(timer);
  return {
    onPointerDown: (event: { currentTarget: Element; clientY: number }) => {
      cancel();
      const el = event.currentTarget;
      startY = event.clientY;
      timer = setTimeout(() => open(el.getBoundingClientRect()), 450);
    },
    onPointerMove: (event: { clientY: number }) => Math.abs(event.clientY - startY) > 10 && cancel(),
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu: (event: { preventDefault: () => void; currentTarget: Element }) => {
      event.preventDefault();
      cancel();
      open(event.currentTarget.getBoundingClientRect());
    },
  };
}
