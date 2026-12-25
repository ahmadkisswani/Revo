import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { en, type MessageKey } from "./en";

export type Language = "en" | "ar";
type Dictionary = Record<MessageKey, string>;

/**
 * English is in the main file (it is also the fallback). Arabic is its own file, downloaded only
 * by people who use Arabic, so nobody downloads both languages before the first screen.
 */
const DICTIONARIES: Partial<Record<Language, Dictionary>> = { en };
const LOADERS: Record<Language, () => Promise<Dictionary>> = {
  en: () => Promise.resolve(en),
  ar: () => import("./ar").then((m) => m.ar),
};
const loading = new Map<Language, Promise<Dictionary>>();

/** Downloads a language once; later calls get the same answer. A failed download can be tried again. */
export function loadLanguage(language: Language): Promise<Dictionary> {
  const ready = DICTIONARIES[language];
  if (ready) return Promise.resolve(ready);
  let pending = loading.get(language);
  if (!pending) {
    pending = LOADERS[language]().then(
      (dictionary) => (DICTIONARIES[language] = dictionary),
      (problem: unknown) => {
        loading.delete(language);
        throw problem;
      },
    );
    loading.set(language, pending);
  }
  return pending;
}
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

// Start the download while the rest of the app loads, so the first screen does not wait longer.
if (typeof window !== "undefined" && initialLanguage() !== "en")
  void loadLanguage(initialLanguage()).catch(() => undefined);

interface I18n {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: MessageKey) => string;
  /**
   * A count in words, with the right form for the number: Arabic has one, two, few (3–10),
   * many (11–99) and other (100+), English one and other. Keys are `<base>.<form>`; `{n}` is the number.
   */
  tn: (base: string, count: number) => string;
  /** Translates an error code from the API or the shared schemas; unknown codes get a generic message. */
  error: (code: string | undefined) => string;
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children, language: forced }: { children: ReactNode; language?: Language }) {
  const [language, setLanguageState] = useState<Language>(() => forced ?? initialLanguage());
  const dictionary = DICTIONARIES[language];
  const [, setLoaded] = useState(0);

  // The language's file is not here yet (the first visit in Arabic): show nothing for that moment,
  // not English. If it can't be downloaded (offline), English it is.
  useEffect(() => {
    if (dictionary) return;
    let current = true;
    loadLanguage(language).then(
      () => current && setLoaded((n) => n + 1),
      () => current && setLanguageState("en"),
    );
    return () => {
      current = false;
    };
  }, [language, dictionary]);

  useEffect(() => {
    if (!dictionary) return;
    document.documentElement.lang = language;
    // The service worker writes notifications in the app's language (ADR 0032).
    if (typeof caches !== "undefined")
      void caches
        .open("revo-v1-prefs")
        .then((cache) => cache.put("/__lang", new Response(language)))
        .catch(() => undefined);
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  }, [language, dictionary]);

  // The screen keeps its language until the new one is downloaded, then switches at once.
  const setLanguage = useCallback((next: Language) => {
    const apply = () => {
      setLanguageState(next);
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // not persisted; still applied for this visit
      }
    };
    if (DICTIONARIES[next]) apply();
    else void loadLanguage(next).then(apply, () => undefined);
  }, []);

  const value = useMemo<I18n | null>(() => {
    if (!dictionary) return null;
    const t = (key: MessageKey) => dictionary[key];
    const error = (code: string | undefined) => {
      // "content.<action>.<reason>@<until>" (ADR 0066): why, then what happened and until when.
      const [base = "", until] = (code ?? "").split("@");
      const key = `error.${base}` as MessageKey;
      if (key in dictionary) return dictionary[key];
      const blocked = /^content\.(blocked|warning|suspended)\.(.+)$/.exec(base);
      if (!blocked) return dictionary["error.generic"];
      const [, action, reason] = blocked;
      const why = `error.content.reason.${reason}` as MessageKey;
      if (!(why in dictionary)) return dictionary[`error.content.${action}` as MessageKey];
      if (action !== "suspended")
        return `${dictionary[why]} ${dictionary[`error.content.next.${action}` as MessageKey]}`;
      const end = until ? new Date(until) : null;
      const next =
        end && end.getUTCFullYear() >= 9999
          ? dictionary["error.content.next.banned"]
          : end && !Number.isNaN(end.getTime())
            ? dictionary["error.content.next.suspendedUntil"].replace(
                "{date}",
                end.toLocaleDateString(language === "ar" ? "ar-JO-u-nu-latn" : "en-US", {
                  dateStyle: "long",
                }),
              )
            : dictionary["error.content.next.suspended"];
      return `${dictionary[why]} ${next} ${dictionary["error.content.next.appeal"]}`;
    };
    const rules = new Intl.PluralRules(language === "ar" ? "ar" : "en");
    const tn = (base: string, count: number) => {
      const exact = count === 0 ? `${base}.zero` : `${base}.${rules.select(count)}`;
      const key = (exact in dictionary ? exact : `${base}.other`) as MessageKey;
      return (dictionary[key] ?? "").replace(
        "{n}",
        count.toLocaleString(language === "ar" ? "ar-JO-u-nu-latn" : "en"),
      );
    };
    return { language, setLanguage, t, tn, error };
  }, [language, dictionary, setLanguage]);

  if (!value) return null;
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n must be used inside I18nProvider");
  return context;
}
