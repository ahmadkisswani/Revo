import { carInput, POPULAR_MAKES } from "@revo/contracts";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { lookUpVin, uploadCarPhoto, useAddCar } from "../api/garage";
import { Field } from "../components/Field";
import { useI18n } from "../i18n";
import { prepareForUpload } from "../lib/image";
import { fieldErrors, requestErrors } from "./form-errors";

const LAST_YEAR = new Date().getFullYear() + 1;
const YEARS = Array.from({ length: LAST_YEAR - 1949 }, (_, i) => LAST_YEAR - i);

/** One short form. Only make, model and year are needed; the VIN can fill them in. */
export function AddCar() {
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const addCar = useAddCar();
  const [values, setValues] = useState({ make: "", model: "", year: "", nickname: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [vin, setVin] = useState("");
  const [vinState, setVinState] = useState<"idle" | "loading" | "found" | "notFound">("idle");
  const [saving, setSaving] = useState(false);

  const set = (key: keyof typeof values) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setValues((current) => ({ ...current, [key]: event.target.value }));

  function onPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setPhoto(file);
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return file ? URL.createObjectURL(file) : null;
    });
  }

  async function onVin() {
    setVinState("loading");
    try {
      const details = await lookUpVin(vin);
      if (!details.make && !details.model && !details.year) {
        setVinState("notFound");
        return;
      }
      setValues((current) => ({
        ...current,
        make: details.make ?? current.make,
        model: details.model ?? current.model,
        year: details.year ? String(details.year) : current.year,
      }));
      setVinState("found");
    } catch (failure) {
      setVinState("idle");
      setErrors(requestErrors(failure));
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = carInput.safeParse(values);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const car = await addCar.mutateAsync(parsed.data);
      if (photo) {
        try {
          await uploadCarPhoto(car.id, await prepareForUpload(photo));
        } catch {
          // The car is saved; the photo can be added again from the car page.
          navigate(`/cars/${car.id}?photo=failed`, { replace: true });
          return;
        }
      }
      navigate("/garage", { replace: true });
    } catch (failure) {
      setErrors(requestErrors(failure));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <header className="topbar">
        <Link to="/garage" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">{t("garage.add")}</h1>
        <span aria-hidden="true" />
      </header>
      <form className="page__body" onSubmit={onSubmit} noValidate>
        {(errors.form || errors.garage) && (
          <p className="notice" role="alert">
            {error(errors.garage ?? errors.form)}
          </p>
        )}

        <label className="photo-picker">
          {preview ? (
            <img src={preview} alt={t("garage.photoPreview")} />
          ) : (
            <span className="photo-picker__empty">{t("garage.addPhoto")}</span>
          )}
          <input type="file" accept="image/*" className="visually-hidden" onChange={onPhoto} />
        </label>
        {errors.photo && <p className="field__error">{error(errors.photo)}</p>}

        <details className="vin">
          <summary>{t("garage.vinSummary")}</summary>
          <div className="vin__row">
            <Field
              label={t("garage.vin")}
              name="vin"
              dir="ltr"
              autoCapitalize="characters"
              maxLength={17}
              value={vin}
              onChange={(event) => setVin(event.target.value)}
              error={errors.vin && error(errors.vin)}
            />
            <button
              className="button"
              type="button"
              onClick={onVin}
              disabled={vinState === "loading" || !vin}
            >
              {vinState === "loading" ? t("app.loading") : t("garage.vinFill")}
            </button>
          </div>
          {vinState === "found" && <p className="field__hint">{t("garage.vinFound")}</p>}
          {vinState === "notFound" && <p className="field__hint">{t("garage.vinNotFound")}</p>}
        </details>

        <Field
          label={t("garage.make")}
          name="make"
          list="popular-makes"
          autoComplete="off"
          value={values.make}
          onChange={set("make")}
          error={errors.make && error(errors.make)}
        />
        <datalist id="popular-makes">
          {POPULAR_MAKES.map((make) => (
            <option key={make} value={make} />
          ))}
        </datalist>
        <Field
          label={t("garage.model")}
          name="model"
          autoComplete="off"
          value={values.model}
          onChange={set("model")}
          error={errors.model && error(errors.model)}
        />
        <div className="field">
          <label className="field__label" htmlFor="year">
            {t("garage.year")}
          </label>
          <select
            id="year"
            name="year"
            className="field__input"
            value={values.year}
            onChange={set("year")}
            aria-invalid={errors.year ? true : undefined}
          >
            <option value="">{t("garage.pickYear")}</option>
            {YEARS.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
          {errors.year && <p className="field__error">{error(errors.year)}</p>}
        </div>
        <Field
          label={t("garage.nickname")}
          name="nickname"
          hint={t("garage.nicknameHint")}
          value={values.nickname}
          onChange={set("nickname")}
          error={errors.nickname && error(errors.nickname)}
        />

        <button className="button button--primary button--block" type="submit" disabled={saving}>
          {saving ? t("me.saving") : t("garage.save")}
        </button>
      </form>
    </>
  );
}
