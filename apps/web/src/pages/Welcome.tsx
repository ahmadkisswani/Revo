import { Link } from "react-router";
import { Icon, type IconName } from "../components/Icon";
import { LanguageSwitch } from "../components/LanguageSwitch";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";

const FEATURES: { icon: IconName; title: MessageKey; text: MessageKey }[] = [
  { icon: "garage", title: "landing.garage", text: "landing.garageText" },
  { icon: "comment", title: "landing.ask", text: "landing.askText" },
  { icon: "market", title: "landing.market", text: "landing.marketText" },
  { icon: "search", title: "landing.search", text: "landing.searchText" },
  { icon: "key", title: "landing.safe", text: "landing.safeText" },
  { icon: "globe", title: "landing.anywhere", text: "landing.anywhereText" },
];

const SCREENS: { name: string; label: MessageKey }[] = [
  { name: "feed", label: "landing.screenFeed" },
  { name: "market", label: "landing.screenMarket" },
  { name: "listing", label: "landing.screenListing" },
  { name: "search", label: "landing.screenSearch" },
  { name: "alerts", label: "landing.screenAlerts" },
  { name: "me", label: "landing.screenMe" },
];

const STEPS: { title: MessageKey; text: MessageKey }[] = [
  { title: "landing.step1", text: "landing.step1Text" },
  { title: "landing.step2", text: "landing.step2Text" },
  { title: "landing.step3", text: "landing.step3Text" },
];

/**
 * The landing page: what Revo is, real screens, and the way in. Phones: one column, the phone
 * pictures under the words. Computers: words on the left, two phones on the right.
 */
export function Welcome() {
  const { t, language } = useI18n();
  const shot = (name: string) => `/landing/${name}-${language}.webp`;

  return (
    <div className="landing">
      <header className="landing__nav">
        <span className="wordmark" aria-label="Revo">
          REVO
        </span>
        <nav className="landing__nav-actions" aria-label={t("landing.menu")}>
          <LanguageSwitch compact />
          <Link to="/sign-in" className="landing__nav-link">
            {t("signUp.signInLink")}
          </Link>
          <Link to="/sign-up" className="button button--signal button--small">
            {t("landing.join")}
          </Link>
        </nav>
      </header>

      <main>
        <section className="landing__hero">
          <div className="landing__intro">
            <p className="landing__eyebrow">{t("landing.eyebrow")}</p>
            <h1 className="landing__title">
              {t("welcome.title1")}
              <br />
              <span>{t("welcome.title2")}</span>
            </h1>
            <p className="landing__lead">{t("welcome.text")}</p>
            <div className="landing__cta">
              <Link to="/sign-up" className="button button--signal">
                {t("welcome.create")}
              </Link>
              <Link to="/sign-in" className="button landing__ghost">
                {t("welcome.signIn")}
              </Link>
            </div>
            <p className="landing__note">{t("landing.free")}</p>
          </div>
          <div className="landing__phones" aria-hidden="true">
            <img
              className="landing__phone landing__phone--back"
              src={shot("market")}
              alt=""
              width={270}
              height={584}
            />
            <img
              className="landing__phone landing__phone--front"
              src={shot("feed")}
              alt=""
              width={270}
              height={584}
            />
          </div>
        </section>

        <div className="stripe" aria-hidden="true" />

        <section className="landing__section" aria-labelledby="features-title">
          <h2 id="features-title" className="landing__heading">
            {t("landing.featuresTitle")}
          </h2>
          <ul className="landing__features">
            {FEATURES.map((feature) => (
              <li key={feature.title} className="landing__feature">
                <span className="landing__feature-icon">
                  <Icon name={feature.icon} size={26} />
                </span>
                <h3>{t(feature.title)}</h3>
                <p>{t(feature.text)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="landing__section landing__section--screens" aria-labelledby="screens-title">
          <h2 id="screens-title" className="landing__heading">
            {t("landing.screensTitle")}
          </h2>
          <ul className="landing__screens">
            {SCREENS.map((screen) => (
              <li key={screen.name}>
                <img src={shot(screen.name)} alt={t(screen.label)} loading="lazy" width={270} height={584} />
                <span>{t(screen.label)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="landing__section" aria-labelledby="steps-title">
          <h2 id="steps-title" className="landing__heading">
            {t("landing.stepsTitle")}
          </h2>
          <ol className="landing__steps">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <span className="landing__step-number">{index + 1}</span>
                <h3>{t(step.title)}</h3>
                <p>{t(step.text)}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="landing__final">
          <h2>{t("landing.finalTitle")}</h2>
          <p>{t("landing.finalText")}</p>
          <Link to="/sign-up" className="button button--signal">
            {t("landing.finalButton")}
          </Link>
        </section>
      </main>

      <footer className="landing__footer">
        <span className="wordmark">REVO</span>
        <span>{t("landing.footer")}</span>
      </footer>
    </div>
  );
}
