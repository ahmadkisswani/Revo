import { GENDERS, MIN_AGE, type DetailsResponse, type Gender } from "@revo/contracts";
import { useMemo, useState, type FormEvent } from "react";
import { useDetails, useSaveDetails } from "../api/people";
import { useI18n } from "../i18n";
import { countries } from "../lib/countries";

const deviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || null;

/**
 * "About you" (ADR 0039): private details, all optional. Empty items start filled with Revo's
 * suggestion (network location, this phone's time zone and language), marked as suggestions;
 * nothing is saved until the person taps Save.
 */
export function AboutYou() {
  const details = useDetails();
  if (!details.data) return <div className="skeleton post post--skeleton" aria-busy="true" />;
  return <AboutYouForm data={details.data} />;
}

function AboutYouForm({ data }: { data: DetailsResponse }) {
  const { t, language } = useI18n();
  const save = useSaveDetails();
  const { details, suggested } = data;
  const [country, setCountry] = useState(details.country ?? suggested.country ?? "");
  const [city, setCity] = useState(details.city ?? suggested.city ?? "");
  const [birthYear, setBirthYear] = useState(details.birthYear ? String(details.birthYear) : "");
  const [gender, setGender] = useState<Gender | "">(details.gender ?? "");
  const [saved, setSaved] = useState(false);
  const guessedCountry = !details.country && !!suggested.country && country === suggested.country;
  const guessedCity = !details.city && !!suggested.city && city === suggested.city;
  const list = useMemo(() => countries(language), [language]);
  const lastYear = new Date().getFullYear() - MIN_AGE;
  const years = Array.from({ length: lastYear - 1929 }, (_, i) => lastYear - i);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    save.mutate(
      {
        country: country || null,
        city: city.trim() || null,
        birthYear: birthYear ? Number(birthYear) : null,
        gender: gender || null,
        language,
        timeZone: details.timeZone ?? suggested.timeZone ?? deviceTimeZone(),
      },
      { onSuccess: () => setSaved(true) },
    );
  };

  return (
    <div className="stack about-you">
      <p className="field__hint">{t("details.intro")}</p>
      <form className="stack" onSubmit={onSubmit} noValidate>
        <div className="field">
          <label className="field__label" htmlFor="details-country">
            {t("details.countryLabel")}
          </label>
          <select
            id="details-country"
            className="field__input"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
          >
            <option value="">{t("details.notSay")}</option>
            {list.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
          {guessedCountry && <p className="field__hint about-you__guess">{t("details.guessed")}</p>}
        </div>
        <div className="field">
          <label className="field__label" htmlFor="details-city">
            {t("details.cityLabel")}
          </label>
          <input
            id="details-city"
            className="field__input"
            dir="auto"
            maxLength={60}
            autoComplete="address-level2"
            value={city}
            onChange={(e) => setCity(e.target.value)}
          />
          {guessedCity && <p className="field__hint about-you__guess">{t("details.guessed")}</p>}
        </div>
        <div className="field">
          <label className="field__label" htmlFor="details-year">
            {t("details.birthYearLabel")}
          </label>
          <select
            id="details-year"
            className="field__input"
            value={birthYear}
            onChange={(e) => setBirthYear(e.target.value)}
          >
            <option value="">{t("details.notSay")}</option>
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
          <p className="field__hint">{t("details.birthYearWhy")}</p>
        </div>
        <fieldset className="field about-you__gender">
          <legend className="field__label">{t("details.genderLabel")}</legend>
          <div className="chips">
            {GENDERS.map((g) => (
              <button
                key={g}
                type="button"
                className="chip"
                aria-pressed={gender === g}
                onClick={() => setGender(gender === g ? "" : g)}
              >
                {t(`details.gender.${g}`)}
              </button>
            ))}
          </div>
        </fieldset>
        {save.isError && (
          <p className="field__error" role="alert">
            {t("error.generic")}
          </p>
        )}
        <button type="submit" className="button button--signal button--block" disabled={save.isPending}>
          {t("details.save")}
        </button>
        {saved && (
          <p className="field__hint" role="status">
            {t("details.saved")}
          </p>
        )}
      </form>

      <h2 className="settings__group">{t("details.privacy")}</h2>
      <label className="switch-row">
        <span>
          <strong>{t("details.suggestions")}</strong>
          <small className="muted">{t("details.suggestionsText")}</small>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={details.suggestions}
          disabled={save.isPending}
          onChange={(e) => save.mutate({ suggestions: e.target.checked })}
        />
      </label>
      <label className="switch-row">
        <span>
          <strong>{t("details.partners")}</strong>
          <small className="muted">{t("details.partnersText")}</small>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={details.partners}
          disabled={save.isPending}
          onChange={(e) => save.mutate({ partners: e.target.checked })}
        />
      </label>
      <p className="field__hint">{t("details.private")}</p>
    </div>
  );
}
