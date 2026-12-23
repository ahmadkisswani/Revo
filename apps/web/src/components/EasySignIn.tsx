import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import {
  GOOGLE_REDIRECT_FLAG,
  SignInProblem,
  openGooglePopup,
  preloadGoogle,
  passkeysSupported,
  useAuthConfig,
  useGoogleSignIn,
  usePasskeySignIn,
} from "../api/easy-sign-in";
import { useI18n } from "../i18n";
import { GoogleLogo } from "./GoogleLogo";
import { Icon } from "./Icon";

/** "Continue with Google" and "Sign in with a passkey", above the email form. */
export function EasySignIn({ passkey = false }: { passkey?: boolean }) {
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const config = useAuthConfig();
  const google = useGoogleSignIn();
  const passkeySignIn = usePasskeySignIn();
  const resumed = useRef(false);
  const hasGoogle = Boolean(config.data?.google);
  const showPasskey = passkey && passkeysSupported();

  // Google's sign-in code is downloaded now, so a tap can open its window at once.
  useEffect(() => preloadGoogle(config.data?.google), [config.data?.google]);

  // Back from Google after a blocked pop-up: finish signing in.
  useEffect(() => {
    if (!hasGoogle || resumed.current || sessionStorage.getItem(GOOGLE_REDIRECT_FLAG) !== "1") return;
    resumed.current = true;
    google.mutate("redirect-result", { onSuccess: (user) => user && navigate("/home", { replace: true }) });
  }, [hasGoogle, google, navigate]);

  if (!hasGoogle && !showPasskey) return null;

  const problem = [google.error, passkeySignIn.error].find((failure) => failure instanceof SignInProblem) as
    SignInProblem | undefined;
  const busy = google.isPending || passkeySignIn.isPending;

  return (
    <div className="easy-sign-in">
      {problem && !problem.code.endsWith("cancelled") && (
        <p className="notice" role="alert">
          {error(problem.code)}
        </p>
      )}
      {hasGoogle && (
        <button
          type="button"
          className="button--google"
          disabled={busy}
          onClick={() => {
            // Opened here, inside the tap, or phones block Google's window.
            const opened = openGooglePopup();
            google.mutate(opened ? { opened } : "popup", {
              onSuccess: (user) => user && navigate("/home", { replace: true }),
            });
          }}
        >
          <GoogleLogo />
          <span>{google.isPending ? t("easy.working") : t("easy.google")}</span>
        </button>
      )}
      {showPasskey && (
        <>
          <button
            type="button"
            className="button button--block"
            disabled={busy}
            onClick={() =>
              passkeySignIn.mutate(undefined, { onSuccess: () => navigate("/home", { replace: true }) })
            }
          >
            <Icon name="key" size={20} />
            {passkeySignIn.isPending ? t("easy.working") : t("easy.passkey")}
          </button>
          <p className="field__hint">{t("easy.passkeyHint")}</p>
        </>
      )}
      <p className="divider">
        <span>{t("easy.or")}</span>
      </p>
    </div>
  );
}
