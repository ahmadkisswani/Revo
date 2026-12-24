import type { GroupInput } from "@revo/contracts";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useGroup, useGroupPhoto, useSaveGroup } from "../api/groups";
import { GroupPhoto, usePreview } from "../components/GroupPhoto";
import { useI18n } from "../i18n";
import { requestErrors } from "./form-errors";

/** Create a group, or edit one you moderate (only the owner changes public/private). */
export function GroupForm() {
  const { id } = useParams();
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const existing = useGroup(id ?? "");
  const save = useSaveGroup(id);
  const g = id ? existing.data : undefined;
  const [form, setForm] = useState<GroupInput | null>(null);
  const value: GroupInput = form ?? {
    name: g?.name ?? "",
    about: g?.about ?? "",
    rules: g?.rules ?? "",
    make: g?.make ?? "",
    model: g?.model ?? "",
    visibility: g?.visibility ?? "public",
  };
  const set = (patch: Partial<GroupInput>) => setForm({ ...value, ...patch });
  const [problem, setProblem] = useState<string | null>(null);
  const isOwner = !id || g?.me?.role === "owner";
  // The photo: picked now, uploaded after the group is saved (a new group has no id yet).
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const preview = usePreview(photo);
  const savePhoto = useGroupPhoto();
  const shownPhoto = preview ?? (removePhoto ? null : (g?.photoUrl ?? null));

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setProblem(null);
    try {
      const saved = await save.mutateAsync(isOwner ? value : { ...value, visibility: g!.visibility });
      if (photo || (removePhoto && g?.photoUrl)) {
        // The group is saved either way; a failed photo upload is retried from the group page.
        await savePhoto.mutateAsync({ groupId: saved.id, photo }).catch(() => undefined);
      }
      navigate(`/groups/${saved.id}`, { replace: true });
    } catch (failure) {
      setProblem(Object.values(requestErrors(failure))[0] ?? "generic");
    }
  };

  return (
    <>
      <header className="topbar">
        <Link to={id ? `/groups/${id}` : "/groups"} className="topbar__back">
          {t("app.cancel")}
        </Link>
        <h1 className="topbar__title">{t(id ? "group.edit" : "group.create")}</h1>
        <span aria-hidden="true" />
      </header>
      <form className="page__body stack" onSubmit={onSubmit}>
        <div className="group-form__photo">
          <GroupPhoto
            url={shownPhoto}
            onPick={(blob) => {
              setPhoto(blob);
              setRemovePhoto(false);
            }}
          />
          <div className="stack stack--tight">
            <span className="field__label">{t("group.photo")}</span>
            <span className="field__hint">{t("group.photoHint")}</span>
            {shownPhoto && (
              <button
                type="button"
                className="button button--quiet button--small group-form__remove"
                onClick={() => {
                  setPhoto(null);
                  setRemovePhoto(true);
                }}
              >
                {t("group.photoRemove")}
              </button>
            )}
          </div>
        </div>
        <label className="field">
          <span className="field__label">{t("group.name")}</span>
          <input
            className="field__input"
            dir="auto"
            required
            minLength={3}
            maxLength={60}
            value={value.name}
            onChange={(e) => set({ name: e.target.value })}
          />
        </label>
        <div className="field-row">
          <label className="field">
            <span className="field__label">{t("group.make")}</span>
            <input
              className="field__input"
              dir="auto"
              maxLength={40}
              value={value.make}
              placeholder="BMW"
              onChange={(e) => set({ make: e.target.value })}
            />
          </label>
          <label className="field">
            <span className="field__label">{t("group.model")}</span>
            <input
              className="field__input"
              dir="auto"
              maxLength={40}
              value={value.model}
              placeholder="E46"
              onChange={(e) => set({ model: e.target.value })}
            />
          </label>
        </div>
        <label className="field">
          <span className="field__label">{t("group.about")}</span>
          <textarea
            className="field__input"
            dir="auto"
            rows={3}
            maxLength={1000}
            value={value.about}
            onChange={(e) => set({ about: e.target.value })}
          />
        </label>
        <label className="field">
          <span className="field__label">{t("group.rules")}</span>
          <textarea
            className="field__input"
            dir="auto"
            rows={4}
            maxLength={2000}
            value={value.rules}
            placeholder={t("group.rulesHint")}
            onChange={(e) => set({ rules: e.target.value })}
          />
        </label>
        {isOwner && (
          <fieldset className="field choices">
            <legend className="field__label">{t("group.who")}</legend>
            {(["public", "private"] as const).map((v) => (
              <label key={v} className="choice">
                <input
                  type="radio"
                  name="visibility"
                  checked={value.visibility === v}
                  onChange={() => set({ visibility: v })}
                />
                <span>
                  <strong>{t(v === "public" ? "group.public" : "group.private")}</strong>
                  <span className="field__hint">
                    {t(v === "public" ? "group.publicHint" : "group.privateHint")}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {problem && (
          <p className="field__error" role="alert">
            {error(problem)}
          </p>
        )}
        <button className="button button--signal button--block" disabled={save.isPending}>
          {t(id ? "group.save" : "group.create")}
        </button>
      </form>
    </>
  );
}
