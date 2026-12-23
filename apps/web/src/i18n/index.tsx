import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ar } from "./ar";
import { en, type MessageKey } from "./en";

export type Language = "en" | "ar";

const DICTIONARIES: Record<Language, Record<MessageKey, string>> = { en, ar };
const STORAGE_KEY = "revo.language";

export const LANGUAGES: { code: Language; label: string }[] = [
  { code: "en", label: "English" },
  { code: "ar", label: "العربية" },
];

function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "en" || saved === "ar") return saved;
  } catch {
    // storage can be unavailable (private mode); fall back to the browser language
  }
  return navigator.language?.toLowerCase().startsWith("ar") ? "ar" : "en";
}

interface I18n {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: MessageKey) => string;
  /** Translates an error code from the API or the shared schemas; unknown codes get a generic message. */
  error: (code: string | undefined) => string;
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children, language: forced }: { children: ReactNode; language?: Language }) {
  const [language, setLanguageState] = useState<Language>(() => forced ?? initialLanguage());

  useEffect(() => {
    document.documentElement.lang = language;
    // The service worker writes notifications in the app's language (ADR 0032).
    if (typeof caches !== "undefined")
      void caches
        .open("revo-v1-prefs")
        .then((cache) => cache.put("/__lang", new Response(language)))
        .catch(() => undefined);
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  }, [language]);

  const setLanguage = useCallback((next: Language) => {
    setLanguageState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // not persisted; still applied for this visit
    }
  }, []);

  const value = useMemo<I18n>(() => {
    const dictionary = DICTIONARIES[language];
    const t = (key: MessageKey) => dictionary[key];
    const error = (code: string | undefined) => {
      const key = `error.${code}` as MessageKey;
      return key in dictionary ? dictionary[key] : dictionary["error.generic"];
    };
    return { language, setLanguage, t, error };
  }, [language, setLanguage]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n must be used inside I18nProvider");
  return context;
}
