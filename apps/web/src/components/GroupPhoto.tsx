import { useEffect, useMemo, type ChangeEvent } from "react";
import { useI18n } from "../i18n";
import { prepareForUpload } from "../lib/image";
import { Icon } from "./Icon";

/**
 * A group's photo: a fixed rounded square, the photo always cropped to fill it (styles:
 * .group-row__pic). With `onPick` (owner and moderators), tapping it opens the photo picker and
 * a small camera shows it changes the photo; editing the group itself is the pencil in the top bar
 * (ADR 0030).
 */
export function GroupPhoto({
  url,
  onPick,
  busy,
  className = "",
}: {
  url: string | null;
  onPick?: (photo: Blob) => void;
  busy?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const picture = url ? (
    <img src={url.startsWith("blob:") ? url : `${url}?w=320`} alt="" />
  ) : (
    <Icon name="people" size={32} />
  );
  if (!onPick)
    return (
      <span className={`group-row__pic group-head__pic ${className}`} aria-hidden="true">
        {picture}
      </span>
    );
  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) onPick(await prepareForUpload(file).catch(() => file));
  };
  return (
    <label
      className={`group-row__pic group-head__pic group-photo--edit ${className}`}
      aria-busy={busy || undefined}
    >
      {picture}
      <span className="me-profile__badge" aria-hidden="true">
        <Icon name="camera" size={14} />
      </span>
      <input
        type="file"
        accept="image/*"
        className="visually-hidden"
        aria-label={t("group.photoChange")}
        onChange={choose}
      />
    </label>
  );
}

/** A local preview address for a picked photo, freed when it changes. */
export function usePreview(photo: Blob | null): string | null {
  const url = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url]);
  return url;
}
