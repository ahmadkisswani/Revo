import { Fragment, useEffect, type ReactNode } from "react";
import { Link } from "react-router";
import { useSiteConfig } from "../api/config";
import { useSession } from "../api/session";
import { LanguageSwitch } from "../components/LanguageSwitch";
import { LegalLinks } from "../components/LegalLinks";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { LEGAL, blocks, type LegalKind } from "../lib/legal";
import "../styles/legal.css";

/** "{company}" and "{email}" filled in from the server's site settings, each kept in its own direction. */
function useFill() {
  const site = useSiteConfig();
  // Until GET /config answers: a neutral mark, never another environment's values.
  const pending = (key: number) => (
    <span key={key} className="legal__pending" aria-busy="true">
      …
    </span>
  );
  return (text: string): ReactNode[] =>
    text.split(/(\{company\}|\{email\})/).map((part, i) =>
      part === "{company}" ? (
        site ? (
          <bdi key={i}>{site.companyName}</bdi>
        ) : (
          pending(i)
        )
      ) : part === "{email}" ? (
        site ? (
          <bdi key={i}>
            <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>
          </bdi>
        ) : (
          pending(i)
        )
      ) : (
        <Fragment key={i}>{part}</Fragment>
      ),
    );
}

/**
 * Privacy, Terms and Help: public pages, open signed in or out, in English and Arabic, light and
 * dark. The company name and contact email come from GET /config (ADR 0084), never from here.
 */
export function Legal({ kind }: { kind: LegalKind }) {
  const { t } = useI18n();
  const fill = useFill();
  const { data: user } = useSession();
  const page = LEGAL[kind];
  useEffect(() => {
    document.title = `${t(page.title)} · Revo`;
  }, [page.title, t]);

  return (
    <div className="legal">
      <header className="legal__top">
        <Link to={user ? "/settings" : "/"} className="legal__back">
          {t("app.back")}
        </Link>
        <LanguageSwitch compact />
      </header>
      <main className="legal__main">
        <h1 className="legal__title">{t(page.title)}</h1>
        {page.dated && <p className="legal__date">{t("legal.effective")}</p>}
        <p className="legal__intro">{fill(t(page.intro))}</p>
        {page.sections.map((id) => (
          <section key={id} className="legal__section" aria-labelledby={`${id}-title`}>
            <h2 id={`${id}-title`} className="legal__heading">
              {t(`${id}.title` as MessageKey)}
            </h2>
            {blocks(t(`${id}.body` as MessageKey)).map((block, i) =>
              block.kind === "p" ? (
                <p key={i}>{fill(block.text)}</p>
              ) : (
                <ul key={i} className="legal__list">
                  {block.items.map((item, j) => (
                    <li key={j}>{fill(item)}</li>
                  ))}
                </ul>
              ),
            )}
          </section>
        ))}
        <p className="legal__contact">{fill(t("legal.contact"))}</p>
        <LegalLinks current={kind} />
      </main>
    </div>
  );
}
