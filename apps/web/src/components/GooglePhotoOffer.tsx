import { useGooglePhoto, useMyProfile, useUseGooglePhoto } from "../api/people";
import { useSession } from "../api/session";
import { useI18n } from "../i18n";

/**
 * Shown only to someone with no profile photo whose Google account has one (ADR 0039): a preview
 * and one tap to use it. Never applied without that tap.
 */
export function GooglePhotoOffer() {
  const { t } = useI18n();
  const { data: user } = useSession();
  const profile = useMyProfile();
  const noPhoto = profile.isSuccess && !profile.data.avatarUrl;
  const offer = useGooglePhoto(noPhoto);
  const use = useUseGooglePhoto(user?.id);
  if (!noPhoto || !offer.data?.available) return null;
  return (
    <div className="google-photo">
      <img
        src="/api/v1/people/me/google-photo/image"
        alt=""
        width={48}
        height={48}
        className="google-photo__img"
      />
      <span className="google-photo__text">{t("details.googlePhoto")}</span>
      <button
        type="button"
        className="button button--signal button--small"
        disabled={use.isPending}
        onClick={() => use.mutate()}
      >
        {t("details.googlePhotoUse")}
      </button>
      {use.isError && (
        <p className="field__error" role="alert">
          {t("error.generic")}
        </p>
      )}
    </div>
  );
}
