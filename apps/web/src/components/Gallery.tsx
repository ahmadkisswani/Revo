import { RetryImage } from "./RetryImage";
import { useRef, useState, type PointerEvent } from "react";
import { useI18n } from "../i18n";
import { SIZES, photoSources } from "../lib/photos";
import { Icon, type IconName } from "./Icon";

/**
 * Swipeable photos with plain CSS scroll-snap: native swiping on phones, arrow buttons and
 * dots on computers. No carousel library.
 */
export function Gallery({
  urls,
  fallback,
  priority = false,
  onDoubleTap,
}: {
  urls: string[];
  fallback: IconName;
  /** True when the gallery is the main thing on the page, so its first photo loads first. */
  priority?: boolean;
  /**
   * Double tap on a photo (like Instagram). Returns what it did, so the big heart shows filled
   * for a like and broken for an unlike.
   */
  onDoubleTap?: () => "liked" | "unliked";
}) {
  const { t, language } = useI18n();
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [burst, setBurst] = useState<{ id: number; kind: "liked" | "unliked" } | null>(null);
  // The last tap and where the finger went down, so a swipe between photos is not a tap.
  const lastTap = useRef({ time: 0, x: 0, y: 0 });
  const down = useRef({ x: 0, y: 0 });

  const onPointerDown = (event: PointerEvent) => {
    down.current = { x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!onDoubleTap) return;
    const moved = Math.hypot(event.clientX - down.current.x, event.clientY - down.current.y);
    if (moved > 10) return;
    const now = event.timeStamp;
    const previous = lastTap.current;
    const near = Math.hypot(event.clientX - previous.x, event.clientY - previous.y) < 40;
    if (now - previous.time < 300 && near) {
      lastTap.current = { time: 0, x: 0, y: 0 };
      setBurst({ id: now, kind: onDoubleTap() });
    } else {
      lastTap.current = { time: now, x: event.clientX, y: event.clientY };
    }
  };

  if (urls.length === 0) {
    return (
      <div className="gallery gallery--empty">
        <Icon name={fallback} size={64} />
      </div>
    );
  }

  const goTo = (next: number) => {
    const element = track.current;
    if (!element) return;
    const clamped = Math.max(0, Math.min(urls.length - 1, next));
    // In right-to-left pages scrollLeft runs negative.
    const direction = language === "ar" ? -1 : 1;
    element.scrollTo({ left: direction * clamped * element.clientWidth, behavior: "smooth" });
  };

  return (
    <div className="gallery">
      <div
        ref={track}
        className={`gallery__track${onDoubleTap ? " gallery__track--tappable" : ""}`}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onScroll={(event) => {
          const element = event.currentTarget;
          setIndex(Math.round(Math.abs(element.scrollLeft) / element.clientWidth));
        }}
      >
        {urls.map((url, i) => (
          <RetryImage
            key={url}
            {...photoSources(url, SIZES.gallery)}
            alt={`${t("market.photoOf")} ${i + 1} / ${urls.length}`}
            loading={i === 0 ? "eager" : "lazy"}
            fetchPriority={priority && i === 0 ? "high" : undefined}
            decoding="async"
          />
        ))}
      </div>
      {burst && (
        <span
          key={burst.id}
          className={`gallery__burst gallery__burst--${burst.kind}`}
          aria-hidden="true"
          onAnimationEnd={() => setBurst(null)}
        >
          <Icon name="heart" size={96} />
        </span>
      )}
      {urls.length > 1 && (
        <>
          <button
            type="button"
            className="gallery__arrow gallery__arrow--prev"
            onClick={() => goTo(index - 1)}
            disabled={index === 0}
            aria-label="‹"
          >
            ‹
          </button>
          <button
            type="button"
            className="gallery__arrow gallery__arrow--next"
            onClick={() => goTo(index + 1)}
            disabled={index === urls.length - 1}
            aria-label="›"
          >
            ›
          </button>
          <div className="gallery__dots" aria-hidden="true">
            {urls.map((url, i) => (
              <span key={url} className={i === index ? "is-active" : undefined} />
            ))}
          </div>
          <span className="gallery__count" dir="ltr">
            {index + 1} / {urls.length}
          </span>
        </>
      )}
    </div>
  );
}
