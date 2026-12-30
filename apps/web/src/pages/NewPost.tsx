import { POPULAR_MAKES } from "@revo/contracts";
import { MAX_POST_CHARS, MAX_POST_PHOTOS } from "@revo/contracts";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useMyCars } from "../api/garage";
import { useCreatePost } from "../api/posts";
import { carTitle } from "../components/CarCard";
import { useI18n } from "../i18n";
import { prepareForUpload } from "../lib/image";
import { requestErrors } from "./form-errors";

export function NewPost() {
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const cars = useMyCars();
  const create = useCreatePost();
  // From a tag's page, /post/new?tag=e46 starts with "#e46 " (ADR 0038).
  const [body, setBody] = useState(() => {
    const tag = new URLSearchParams(location.search).get("tag");
    return tag ? `#${tag} ` : "";
  });
  const [carId, setCarId] = useState("");
  // Posting inside a group (from the group's page: /post/new?group=<id>).
  const groupId = new URLSearchParams(location.search).get("group");
  // Ask the community (ADR 0033): /post/new?question=1 starts as a question.
  const [question, setQuestion] = useState(
    () => new URLSearchParams(location.search).get("question") === "1",
  );
  const [topic, setTopic] = useState("");
  const [photos, setPhotos] = useState<{ file: File; preview: string }[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // One key for this form: sending again after a lost answer returns the same post (ADR 0078).
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  // Previews are freed when the page closes; removed ones straight away.
  const previews = useRef<string[]>([]);
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL(url)), []);

  function onPhotos(event: ChangeEvent<HTMLInputElement>) {
    const added = Array.from(event.target.files ?? []).map((file) => ({
      file,
      preview: URL.createObjectURL(file),
    }));
    event.target.value = "";
    previews.current.push(...added.map((photo) => photo.preview));
    setPhotos((current) => [...current, ...added].slice(0, MAX_POST_PHOTOS));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!body.trim() && photos.length === 0) return setProblem("post.empty");
    setProblem(null);
    setBusy(true);
    try {
      // Resized on the phone and without location data, like every Revo photo.
      const ready = await Promise.all(photos.map((photo) => prepareForUpload(photo.file)));
      const post = await create.mutateAsync({
        body,
        carId,
        photos: ready,
        groupId: groupId ?? undefined,
        question,
        topic,
        idempotencyKey,
      });
      navigate(`/posts/${post.id}`, { replace: true });
    } catch (failure) {
      setProblem(Object.values(requestErrors(failure))[0] ?? "generic");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="topbar">
        <Link to="/home" className="topbar__back">
          {t("app.cancel")}
        </Link>
        <h1 className="topbar__title">{t(question ? "ask.new" : "posts.new")}</h1>
        <span aria-hidden="true" />
      </header>
      <form className="page__body" onSubmit={onSubmit} noValidate>
        {problem && (
          <p className="notice" role="alert">
            {error(problem)}
          </p>
        )}
        {!groupId && (
          <div className="chips" role="tablist" aria-label={t("ask.kind")}>
            <button
              type="button"
              role="tab"
              className="chip"
              aria-selected={!question}
              onClick={() => setQuestion(false)}
            >
              {t("ask.post")}
            </button>
            <button
              type="button"
              role="tab"
              className="chip"
              aria-selected={question}
              onClick={() => setQuestion(true)}
            >
              {t("ask.question")}
            </button>
          </div>
        )}
        {question && (
          <label className="field">
            <span className="field__label">{t("ask.make")}</span>
            <input
              className="field__input"
              list="new-post-makes"
              value={topic}
              maxLength={40}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={t("ask.makeHint")}
            />
            <datalist id="new-post-makes">
              {POPULAR_MAKES.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
        )}
        <div className="field">
          <label className="visually-hidden" htmlFor="post-body">
            {t("posts.prompt")}
          </label>
          <textarea
            id="post-body"
            className="field__input field__input--area post-composer__text"
            dir="auto"
            rows={5}
            maxLength={MAX_POST_CHARS}
            placeholder={t(question ? "ask.prompt" : "posts.prompt")}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
        </div>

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
            {photos.length < MAX_POST_PHOTOS && (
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
            {t("posts.photosHint")} ({photos.length}/{MAX_POST_PHOTOS})
          </p>
        </div>

        {cars.data && cars.data.length > 0 && (
          <div className="field">
            <label className="field__label" htmlFor="post-car">
              {t("posts.aboutCar")}
            </label>
            <select
              id="post-car"
              className="field__input"
              value={carId}
              onChange={(e) => setCarId(e.target.value)}
            >
              <option value="">{t("posts.noCar")}</option>
              {cars.data.map((car) => (
                <option key={car.id} value={car.id}>
                  {carTitle(car)}
                </option>
              ))}
            </select>
          </div>
        )}

        <button className="button button--primary button--block" disabled={busy}>
          {busy ? t("posts.posting") : t("posts.share")}
        </button>
      </form>
    </>
  );
}
