import { LANGUAGES, useI18n } from "../i18n";

/** Two-option switch. Each language is written in itself, so anyone can find theirs. */
export function LanguageSwitch({ compact = false }: { compact?: boolean }) {
  const { language, setLanguage, t } = useI18n();
  return (
    <div className={compact ? "lang lang--compact" : "lang"} role="group" aria-label={t("me.language")}>
      {LANGUAGES.map((option) => (
        <button
          key={option.code}
          type="button"
          lang={option.code}
          className="lang__option"
          aria-pressed={language === option.code}
          onClick={() => setLanguage(option.code)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
