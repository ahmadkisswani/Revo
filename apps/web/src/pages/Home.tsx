import { Icon } from "../components/Icon";
import { useI18n } from "../i18n";

/** The feed arrives with the garage; until then Home says what is coming and why it is empty. */
export function Home() {
  const { t } = useI18n();
  return (
    <>
      <header className="topbar">
        <span className="wordmark">REVO</span>
      </header>
      <section className="empty" aria-labelledby="home-empty">
        <Icon name="car" size={40} />
        <h1 id="home-empty" className="empty__title">
          {t("home.title")}
        </h1>
        <p className="empty__text">{t("home.text")}</p>
      </section>
    </>
  );
}
