import { MAX_NOTE_LENGTH, type Note } from "@revo/contracts";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useNotes, useSetNote } from "../api/people";
import { useSession } from "../api/session";
import { useI18n } from "../i18n";
import { requestErrors } from "../pages/form-errors";
import { Avatar } from "./Avatar";

/**
 * Car notes (ADR 0049): a row at the top of the Inbox. My note first (or "Add a note"),
 * then people I follow or chat with. Each note lasts 24 hours.
 */
export function NotesRow() {
  const { t } = useI18n();
  const { data: me } = useSession();
  const notes = useNotes();
  const [editing, setEditing] = useState(false);
  const list = notes.data ?? [];
  const mine = list.find((n) => n.mine) ?? null;
  const others = list.filter((n) => !n.mine);
  if (!me) return null;

  return (
    <>
      <ul className="notes" aria-label={t("notes.title")}>
        <li>
          <button type="button" className="notes__item" onClick={() => setEditing(true)}>
            <span className={`notes__bubble${mine ? "" : " notes__bubble--add"}`} dir="auto">
              {mine ? mine.text : t("notes.add")}
            </span>
            <Avatar id={me.id} name={me.displayName} />
            <span className="notes__name">{t("notes.yours")}</span>
          </button>
        </li>
        {others.map((note) => (
          <li key={note.author.id}>
            <Link to={`/people/${note.author.id}`} className="notes__item">
              <span className="notes__bubble" dir="auto">
                {note.text}
              </span>
              <Avatar id={note.author.id} name={note.author.name} url={note.author.avatarUrl} />
              <span className="notes__name" dir="auto">
                {note.author.name}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {editing && <NoteSheet current={mine} onClose={() => setEditing(false)} />}
    </>
  );
}

function NoteSheet({ current, onClose }: { current: Note | null; onClose: () => void }) {
  const { t, error } = useI18n();
  const save = useSetNote();
  const [text, setText] = useState(current?.text ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const left = MAX_NOTE_LENGTH - [...text].length;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setProblem(null);
    try {
      await save.mutateAsync(text.trim());
      onClose();
    } catch (failure) {
      setProblem(Object.values(requestErrors(failure))[0] ?? "generic");
    }
  };

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="note-title">
      <button type="button" className="sheet__backdrop" aria-hidden="true" tabIndex={-1} onClick={onClose} />
      <form className="sheet__panel" onSubmit={submit}>
        <h2 id="note-title" className="sheet__title">
          {t("notes.title")}
        </h2>
        <p className="field__hint">{t("notes.hint")}</p>
        <input
          className="field__input"
          dir="auto"
          autoFocus
          maxLength={MAX_NOTE_LENGTH}
          placeholder={t("notes.placeholder")}
          aria-label={t("notes.title")}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <p className={`notes__left${left < 10 ? " notes__left--low" : ""}`} aria-live="polite">
          {left}
        </p>
        {problem && (
          <p className="field__error" role="alert">
            {error(problem)}
          </p>
        )}
        <button
          type="submit"
          className="button button--signal button--block"
          disabled={save.isPending || !text.trim() || left < 0}
        >
          {t("notes.share")}
        </button>
        {current && (
          <button
            type="button"
            className="button button--block"
            disabled={save.isPending}
            onClick={() => save.mutate(null, { onSuccess: onClose })}
          >
            {t("notes.remove")}
          </button>
        )}
      </form>
    </div>
  );
}
