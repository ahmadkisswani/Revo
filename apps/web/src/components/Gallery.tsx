import { useRef, useState } from "react";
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
}: {
  urls: string[];
  fallback: IconName;
  /** True when the gallery is the main thing on the page, so its first photo loads first. */
  priority?: boolean;
}) {
  const { t, language } = useI18n();
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);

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
        className="gallery__track"
        onScroll={(event) => {
          const element = event.currentTarget;
          setIndex(Math.round(Math.abs(element.scrollLeft) / element.clientWidth));
        }}
      >
        {urls.map((url, i) => (
          <img
            key={url}
            {...photoSources(url, SIZES.gallery)}
            alt={`${t("market.photoOf")} ${i + 1} / ${urls.length}`}
            loading={i === 0 ? "eager" : "lazy"}
            fetchPriority={priority && i === 0 ? "high" : undefined}
            decoding="async"
          />
        ))}
      </div>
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
