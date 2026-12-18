import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";

export function Placeholder({ title, text }: { title: MessageKey; text: MessageKey }) {
  const { t } = useI18n();
  return (
    <>
      <header className="topbar">
        <h1 className="topbar__title">{t(title)}</h1>
      </header>
      <section className="empty">
        <p className="empty__text">{t(text)}</p>
      </section>
    </>
  );
}
