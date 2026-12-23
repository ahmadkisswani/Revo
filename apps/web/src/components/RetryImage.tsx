import { useState, type ImgHTMLAttributes, type SyntheticEvent } from "react";
import { useI18n } from "../i18n";

/**
 * A photo that shows a grey box while it loads and "Tap to retry" if it fails (weak network),
 * instead of a broken image. A fallback the photo sources already have (another address) runs first.
 */
export function RetryImage(props: ImgHTMLAttributes<HTMLImageElement>) {
  const { t } = useI18n();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const { onError, ...rest } = props;
  const handleError = (event: SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget;
    if (onError && !img.dataset.fallback) return onError(event);
    setFailed(true);
  };
  if (failed) {
    return (
      <button
        type="button"
        className="photo-retry"
        onClick={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
      >
        {t("photo.retry")}
      </button>
    );
  }
  return (
    <img key={attempt} {...rest} onError={handleError} className={`photo-loading ${rest.className ?? ""}`} />
  );
}
