import { Link } from "react-router";
import { EasySignIn } from "../components/EasySignIn";
import { LanguageSwitch } from "../components/LanguageSwitch";
import { useI18n } from "../i18n";

export function Welcome() {
  const { t } = useI18n();
  return (
    <div className="app-frame welcome">
      <div className="welcome__top">
        <p className="wordmark" aria-hidden="true">
          REVO
        </p>
        <LanguageSwitch compact />
      </div>
      <div className="welcome__hero">
        <h1 className="welcome__title">
          {t("welcome.title1")}
          <br />
          {t("welcome.title2")}
        </h1>
        <p className="welcome__text">{t("welcome.text")}</p>
      </div>
      <div className="stripe" aria-hidden="true" />
      <div className="welcome__actions">
        <EasySignIn passkey />
        <Link to="/sign-up" className="button button--primary button--block">
          {t("welcome.create")}
        </Link>
        <Link to="/sign-in" className="button button--block">
          {t("welcome.signIn")}
        </Link>
      </div>
    </div>
  );
}
