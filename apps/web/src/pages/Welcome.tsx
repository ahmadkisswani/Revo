import { useState } from "react";
import { hadAccount } from "../api/session";
import { Icon, type IconName } from "../components/Icon";
import { Link } from "react-router";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";

/** Posts from the staging demo people, so the page shows what Revo really looks like. */
const POSTS: {
  photo: string;
  car: string;
  year: string;
  who: MessageKey;
  text: MessageKey;
  stats: MessageKey;
}[] = [
  {
    photo: "m4",
    car: "M4",
    year: "2016",
    who: "landing.post1Who",
    text: "landing.post1",
    stats: "landing.post1Stats",
  },
  {
    photo: "supra-white",
    car: "SUPRA",
    year: "1998",
    who: "landing.post2Who",
    text: "landing.post2",
    stats: "landing.post2Stats",
  },
  {
    photo: "civic-black",
    car: "CIVIC",
    year: "2021",
    who: "landing.post3Who",
    text: "landing.post3",
    stats: "landing.post3Stats",
  },
];

/** How Revo works, in the order people use it: the same icons as inside the app. */
const PATH: { icon: IconName; title: MessageKey; text: MessageKey }[] = [
  { icon: "garage", title: "landing.step1", text: "landing.step1Text" },
  { icon: "post", title: "landing.step2", text: "landing.step2Text" },
  { icon: "comment", title: "landing.step3", text: "landing.step3Text" },
  { icon: "market", title: "landing.step4", text: "landing.step4Text" },
  { icon: "people", title: "landing.step5", text: "landing.step5Text" },
];

const ROWS: { screen: string; title: MessageKey; text: MessageKey }[] = [
  { screen: "feed", title: "landing.askTitle", text: "landing.askText" },
  { screen: "market", title: "landing.marketTitle", text: "landing.marketText" },
  { screen: "search", title: "landing.searchTitle", text: "landing.searchText" },
];

/** A number-plate tag: the car's name the way people see it on the street. */
function Plate({ car, year }: { car: string; year: string }) {
  return (
    <span className="plate" dir="ltr">
      <span className="plate__year">{year}</span>
      <span className="plate__car">{car}</span>
    </span>
  );
}

/**
 * The landing page. It leads with a real car and real posts, then shows three screens.
 * Phones: one column. Computers: the posts sit side by side and screens alternate sides.
 */
export function Welcome() {
  const { t, language, setLanguage } = useI18n();
  const [returning] = useState(hadAccount);

  return (
    <div className="landing">
      <header className="landing__nav">
        <span className="wordmark" aria-label="Revo">
          REVO
        </span>
        <nav className="landing__nav-actions" aria-label={t("landing.menu")}>
          {/* One small button switches to the other language (written in that language). */}
          <button
            type="button"
            className="landing__lang"
            lang={language === "ar" ? "en" : "ar"}
            aria-label={language === "ar" ? "English" : "العربية"}
            onClick={() => setLanguage(language === "ar" ? "en" : "ar")}
          >
            {language === "ar" ? "EN" : "ع"}
          </button>
          <Link to="/sign-in" className="landing__nav-link">
            {t("signUp.signInLink")}
          </Link>
          {!returning && (
            <Link to="/sign-up" className="button button--signal button--small">
              {t("landing.join")}
            </Link>
          )}
        </nav>
      </header>

      <main>
        <section className="landing__hero">
          <img
            className="landing__photo"
            src="/landing/hero-car-small.webp"
            srcSet="/landing/hero-car-small.webp 800w, /landing/hero-car.webp 1344w"
            sizes="100vw"
            alt={t("landing.heroAlt")}
            width={1344}
            height={756}
          />
          <div className="landing__hero-text">
            <h1 className="landing__title">
              {t("welcome.title1")} {t("welcome.title2")}
            </h1>
            <p className="landing__lead">{t("landing.lead")}</p>
            <div className="landing__cta">
              {/* Someone who signed in on this phone before sees "Sign in" first. */}
              {returning ? (
                <>
                  <Link to="/sign-in" className="button button--signal">
                    {t("landing.welcomeBack")}
                  </Link>
                  <Link to="/sign-up" className="button landing__ghost">
                    {t("landing.newAccount")}
                  </Link>
                </>
              ) : (
                <>
                  <Link to="/sign-up" className="button button--signal">
                    {t("welcome.create")}
                  </Link>
                  <Link to="/sign-in" className="button landing__ghost">
                    {t("welcome.signIn")}
                  </Link>
                </>
              )}
            </div>
          </div>
          <p className="landing__credit">
            <Plate car="GR86" year="2022" />
            <span>{t("landing.heroCredit")}</span>
          </p>
        </section>

        <section className="landing__path" aria-labelledby="path-title">
          <h2 id="path-title" className="landing__heading">
            {t("landing.pathTitle")}
          </h2>
          <ol className="path">
            {PATH.map((step) => (
              <li key={step.title} className="path__step">
                <span className="path__icon" aria-hidden="true">
                  <Icon name={step.icon} size={24} />
                </span>
                <span className="path__text">
                  <strong>{t(step.title)}</strong>
                  <span>{t(step.text)}</span>
                </span>
              </li>
            ))}
          </ol>
          <Link to={returning ? "/sign-in" : "/sign-up"} className="button button--signal landing__path-cta">
            {returning ? t("landing.welcomeBack") : t("landing.pathStart")}
          </Link>
        </section>

        <section className="landing__posts" aria-labelledby="posts-title">
          <h2 id="posts-title" className="landing__heading">
            {t("landing.postsTitle")}
          </h2>
          <ul className="landing__post-list">
            {POSTS.map((post) => (
              <li key={post.photo} className="landing__post">
                <div className="landing__post-photo">
                  <img
                    src={`/landing/post-${post.photo}.webp`}
                    alt=""
                    loading="lazy"
                    width={900}
                    height={506}
                  />
                  <Plate car={post.car} year={post.year} />
                </div>
                <p className="landing__post-who">{t(post.who)}</p>
                <p className="landing__post-text">{t(post.text)}</p>
                <p className="landing__post-stats">{t(post.stats)}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="landing__rows" aria-label={t("landing.rowsLabel")}>
          {ROWS.map((row) => (
            <article key={row.screen} className="landing__row">
              <img
                src={`/landing/${row.screen}-${language}.webp`}
                alt=""
                loading="lazy"
                width={270}
                height={584}
              />
              <div>
                <h2>{t(row.title)}</h2>
                <p>{t(row.text)}</p>
              </div>
            </article>
          ))}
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
        <span className="landing__footer-text">{t("landing.footer")}</span>
        <nav className="landing__footer-links" aria-label={t("landing.menu")}>
          <Link to="/sign-in">{t("signUp.signInLink")}</Link>
          <Link to="/sign-up">{t("landing.join")}</Link>
        </nav>
      </footer>
    </div>
  );
}
