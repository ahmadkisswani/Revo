import {
  CURRENCIES,
  listingInput,
  MAX_LISTING_PHOTOS,
  PART_TYPES,
  POPULAR_MAKES,
  type ListingInput,
} from "@revo/contracts";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useMyCars } from "../api/garage";
import { uploadListingPhoto, useCreateListing } from "../api/market";
import { carTitle } from "../components/CarCard";
import { Field } from "../components/Field";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { prepareForUpload } from "../lib/image";
import { fieldErrors, requestErrors } from "./form-errors";

type Category = "car" | "part";

const START = {
  carId: "",
  kind: "sale",
  rentPeriod: "day",
  title: "",
  partType: "",
  condition: "used",
  fitsMake: "",
  fitsModel: "",
  price: "",
  currency: "JOD",
  city: "",
  description: "",
  phone: "",
  whatsapp: false,
};

/** Segmented choice, the same look for every either/or question in the form. */
function Choice<T extends string>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string;
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="choice">
      <legend className="field__label">{legend}</legend>
      <div className="choice__options">
        {options.map((option) => (
          <label key={option.value} className="choice__option">
            <input type="radio" checked={value === option.value} onChange={() => onChange(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function NewListing() {
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const cars = useMyCars();
  const create = useCreateListing();
  const [category, setCategory] = useState<Category>(search.get("part") ? "part" : "car");
  const [values, setValues] = useState({ ...START, carId: search.get("car") ?? "" });
  const [photos, setPhotos] = useState<{ file: File; preview: string }[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Previews are freed when the page closes; removed ones are freed straight away.
  const previews = useRef<string[]>([]);
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), []);

  // Most people have one car: pick it for them.
  const carId = values.carId || (cars.data?.length === 1 ? cars.data[0]!.id : "");

  const set =
    (key: keyof typeof START) =>
    (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setValues((current) => ({ ...current, [key]: event.target.value }));

  function onPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    const added = files.map((file) => ({ file, preview: URL.createObjectURL(file) }));
    previews.current.push(...added.map((photo) => photo.preview));
    setPhotos((current) => [...current, ...added].slice(0, MAX_LISTING_PHOTOS));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const common = {
      price: values.price,
      currency: values.currency,
      city: values.city,
      description: values.description,
      phone: values.phone,
      whatsapp: values.whatsapp,
    };
    const candidate =
      category === "car"
        ? {
            category,
            carId,
            kind: values.kind,
            rentPeriod: values.kind === "rent" ? values.rentPeriod : undefined,
            ...common,
          }
        : {
            category,
            title: values.title,
            partType: values.partType || undefined,
            condition: values.condition,
            fitsMake: values.fitsMake,
            fitsModel: values.fitsModel,
            ...common,
          };
    const parsed = listingInput.safeParse(candidate);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const listing = await create.mutateAsync(parsed.data as ListingInput);
      let failed = false;
      for (const photo of photos) {
        try {
          await uploadListingPhoto(listing.id, await prepareForUpload(photo.file));
        } catch {
          failed = true;
        }
      }
      navigate(`/market/${listing.id}${failed ? "?photos=failed" : ""}`, { replace: true });
    } catch (failure) {
      setErrors(requestErrors(failure));
    } finally {
      setSaving(false);
    }
  }

  const noCars = category === "car" && cars.isSuccess && cars.data.length === 0;

  return (
    <>
      <header className="topbar">
        <Link to="/market" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">{t("newListing.title")}</h1>
        <span aria-hidden="true" />
      </header>
      <form className="page__body" onSubmit={onSubmit} noValidate>
        {errors.form && (
          <p className="notice" role="alert">
            {error(errors.form)}
          </p>
        )}

        <Choice
          legend={t("newListing.what")}
          value={category}
          onChange={(value) => {
            setCategory(value);
            setErrors({});
          }}
          options={[
            { value: "car", label: t("newListing.car") },
            { value: "part", label: t("newListing.part") },
          ]}
        />

        {noCars ? (
          <div className="panel stack">
            <p>{t("newListing.noCars")}</p>
            <Link to="/garage/new" className="button button--primary">
              {t("garage.add")}
            </Link>
          </div>
        ) : (
          <>
            <div className="field">
              <span className="field__label">{t("newListing.photos")}</span>
              <ul className="thumbs thumbs--picker">
                {photos.map((photo, index) => (
                  <li key={photo.preview}>
                    <img src={photo.preview} alt="" />
                    <button
                      type="button"
                      aria-label={t("market.removePhoto")}
                      onClick={() => {
                        URL.revokeObjectURL(photo.preview);
                        setPhotos((current) => current.filter((_, i) => i !== index));
                      }}
                    >
                      ×
                    </button>
                  </li>
                ))}
                {photos.length < MAX_LISTING_PHOTOS && (
                  <li>
                    <label className="thumbs__add">
                      <span aria-hidden="true">+</span>
                      <span className="visually-hidden">{t("market.addPhotos")}</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="visually-hidden"
                        onChange={onPhotos}
                      />
                    </label>
                  </li>
                )}
              </ul>
              <p className="field__hint">
                {t("newListing.photosHint")} ({photos.length}/{MAX_LISTING_PHOTOS})
              </p>
            </div>

            {category === "car" ? (
              <>
                <div className="field">
                  <label className="field__label" htmlFor="car">
                    {t("newListing.pickCar")}
                  </label>
                  <select id="car" className="field__input" value={carId} onChange={set("carId")}>
                    <option value="">—</option>
                    {cars.data?.map((car) => (
                      <option key={car.id} value={car.id}>
                        {carTitle(car)}
                      </option>
                    ))}
                  </select>
                  {errors.carId && <p className="field__error">{error(errors.carId)}</p>}
                </div>
                <Choice
                  legend={t("newListing.deal")}
                  value={values.kind as "sale" | "rent"}
                  onChange={(kind) => setValues((v) => ({ ...v, kind }))}
                  options={[
                    { value: "sale", label: t("newListing.sale") },
                    { value: "rent", label: t("newListing.rent") },
                  ]}
                />
                {values.kind === "rent" && (
                  <Choice
                    legend={t("newListing.period")}
                    value={values.rentPeriod as "day" | "week" | "month"}
                    onChange={(rentPeriod) => setValues((v) => ({ ...v, rentPeriod }))}
                    options={(["day", "week", "month"] as const).map((period) => ({
                      value: period,
                      label: t(`newListing.${period}` as MessageKey),
                    }))}
                  />
                )}
              </>
            ) : (
              <>
                <Field
                  label={t("newListing.partTitle")}
                  hint={t("newListing.partTitleHint")}
                  name="title"
                  value={values.title}
                  onChange={set("title")}
                  error={errors.title && error(errors.title)}
                  maxLength={80}
                />
                <div className="field">
                  <label className="field__label" htmlFor="partType">
                    {t("newListing.partType")}
                  </label>
                  <select
                    id="partType"
                    className="field__input"
                    value={values.partType}
                    onChange={set("partType")}
                  >
                    <option value="">—</option>
                    {PART_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {t(`part.${type}` as MessageKey)}
                      </option>
                    ))}
                  </select>
                  {errors.partType && <p className="field__error">{error(errors.partType)}</p>}
                </div>
                <Choice
                  legend={t("newListing.condition")}
                  value={values.condition as "new" | "used"}
                  onChange={(condition) => setValues((v) => ({ ...v, condition }))}
                  options={[
                    { value: "used", label: t("market.used") },
                    { value: "new", label: t("market.new") },
                  ]}
                />
                <div className="row row--split">
                  <Field
                    label={t("newListing.fitsMake")}
                    hint={t("newListing.optional")}
                    name="fitsMake"
                    list="makes"
                    value={values.fitsMake}
                    onChange={set("fitsMake")}
                  />
                  <Field
                    label={t("newListing.fitsModel")}
                    hint={t("newListing.optional")}
                    name="fitsModel"
                    value={values.fitsModel}
                    onChange={set("fitsModel")}
                  />
                </div>
                <datalist id="makes">
                  {POPULAR_MAKES.map((make) => (
                    <option key={make} value={make} />
                  ))}
                </datalist>
              </>
            )}

            <div className="row row--price">
              <Field
                label={t("newListing.price")}
                name="price"
                inputMode="numeric"
                dir="ltr"
                value={values.price}
                onChange={set("price")}
                error={errors.price && error(errors.price)}
              />
              <div className="field">
                <label className="field__label" htmlFor="currency">
                  {t("newListing.currency")}
                </label>
                <select
                  id="currency"
                  className="field__input"
                  value={values.currency}
                  onChange={set("currency")}
                >
                  {CURRENCIES.map((currency) => (
                    <option key={currency}>{currency}</option>
                  ))}
                </select>
              </div>
            </div>
            <Field
              label={t("newListing.city")}
              name="city"
              autoComplete="address-level2"
              value={values.city}
              onChange={set("city")}
              error={errors.city && error(errors.city)}
            />
            <div className="field">
              <label className="field__label" htmlFor="description">
                {t("newListing.description")}
              </label>
              <textarea
                id="description"
                className="field__input field__input--area"
                dir="auto"
                rows={4}
                maxLength={2000}
                value={values.description}
                onChange={set("description")}
              />
              <p className="field__hint">{t("newListing.descriptionHint")}</p>
            </div>

            <fieldset className="panel stack">
              <legend className="panel__title">{t("newListing.contact")}</legend>
              <p className="field__hint">{t("newListing.contactHint")}</p>
              <Field
                label={t("newListing.phone")}
                hint={t("newListing.optional")}
                name="phone"
                type="tel"
                autoComplete="tel"
                dir="ltr"
                value={values.phone}
                onChange={set("phone")}
                error={errors.phone && error(errors.phone)}
              />
              <label className="check">
                <input
                  type="checkbox"
                  checked={values.whatsapp}
                  disabled={!values.phone.trim()}
                  onChange={(event) => setValues((v) => ({ ...v, whatsapp: event.target.checked }))}
                />
                {t("newListing.whatsapp")}
              </label>
            </fieldset>

            <button className="button button--primary button--block" disabled={saving}>
              {saving ? t("newListing.submitting") : t("newListing.submit")}
            </button>
          </>
        )}
      </form>
    </>
  );
}
