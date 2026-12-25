import { type CSSProperties, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";

/**
 * A photo, full screen, inside the app (ADR 0037). Opening the bare file left people stuck in the
 * installed app, which has no browser back button. Close with ✕, by swiping down or sideways, with Escape, or
 * with the phone's back gesture (the viewer adds one step to the history for that).
 */
export function PhotoViewer({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const { t } = useI18n();
  const [drag, setDrag] = useState({ x: 0, y: 0 });
  const start = useRef<{ x: number; y: number } | null>(null);
  const closed = useRef(false);

  /** Closing by ✕, swipe or Escape also takes back the history step we added. */
  const close = () => {
    if (closed.current) return;
    closed.current = true;
    if (history.state?.revoViewer) history.back();
    onClose();
  };

  useEffect(() => {
    // Back gesture closes the viewer, not the chat.
    history.pushState({ revoViewer: true }, "");
    const onBack = () => {
      closed.current = true;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("popstate", onBack);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("popstate", onBack);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const far = Math.max(Math.abs(drag.x), drag.y);
  return createPortal(
    <div
      className="viewer"
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      style={{ "--viewer-fade": Math.max(0.35, 1 - far / 400) } as CSSProperties}
      onPointerDown={(event) => (start.current = { x: event.clientX, y: event.clientY })}
      onPointerMove={(event) => {
        if (!start.current) return;
        const dx = event.clientX - start.current.x;
        const dy = event.clientY - start.current.y;
        // Follow the finger sideways or down, whichever it moves more.
        setDrag(Math.abs(dx) > dy ? { x: dx, y: 0 } : { x: 0, y: Math.max(0, dy) });
      }}
      onPointerUp={() => {
        start.current = null;
        if (far > 110) close();
        else setDrag({ x: 0, y: 0 });
      }}
      onPointerCancel={() => ((start.current = null), setDrag({ x: 0, y: 0 }))}
    >
      <button type="button" className="viewer__close" aria-label={t("app.close")} onClick={close}>
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </button>
      <img
        src={src}
        alt={alt}
        className="viewer__img"
        draggable={false}
        style={{ transform: `translate(${drag.x}px, ${drag.y}px) scale(${1 - Math.min(far, 300) / 1500})` }}
      />
    </div>,
    document.body,
  );
}
