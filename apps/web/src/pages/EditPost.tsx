import { MAX_POST_CHARS, type Post } from "@revo/contracts";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { useEditPost, usePost } from "../api/posts";
import { useI18n } from "../i18n";
import { ApiRequestError } from "../api/client";
import { requestErrors } from "./form-errors";

/**
 * Edit post (ADR 0081), the same screen as the phone app's: only the words change, photos and
 * the car stay. The server says whether I may edit (canEdit) and screens the new words exactly
 * like a new post, so its answers (including the caring self-harm message) show the same way.
 */
export function EditPost() {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const post = usePost(id);

  return (
    <>
      <header className="topbar">
        <Link to={`/posts/${id}`} className="topbar__back">
          {t("app.cancel")}
        </Link>
        <h1 className="topbar__title">{t("posts.editPost")}</h1>
        <span aria-hidden="true" />
      </header>
      {post.isPending && (
        <section className="page__body">
          <div className="skeleton post post--skeleton" aria-busy="true" />
        </section>
      )}
      {/* Someone else's post: show the post itself, not "not here any more". */}
      {post.data && !post.data.canEdit && <Navigate to={`/posts/${post.data.id}`} replace />}
      {post.isError && (
        <section className="page__body">
          <p className="notice">{t("posts.notFound")}</p>
        </section>
      )}
      {post.data?.canEdit && <EditForm post={post.data} />}
    </>
  );
}

function EditForm({ post }: { post: Post }) {
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const edit = useEditPost(post.id);
  const [body, setBody] = useState(post.body ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [gone, setGone] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem(null);
    setGone(false);
    try {
      await edit.mutateAsync(body);
      navigate(`/posts/${post.id}`, { replace: true });
    } catch (failure) {
      // Deleted while editing: say so, like the post page.
      if (failure instanceof ApiRequestError && failure.problem.status === 404) {
        setGone(true);
        return;
      }
      setProblem(Object.values(requestErrors(failure))[0] ?? "generic");
    }
  }

  return (
    <form className="page__body" onSubmit={onSubmit} noValidate>
      {gone && (
        <p className="notice" role="alert">
          {t("posts.notFound")}
        </p>
      )}
      {problem && (
        <p className="notice" role="alert">
          {error(problem)}
        </p>
      )}
      <div className="field">
        <label className="visually-hidden" htmlFor="edit-post-body">
          {t("posts.prompt")}
        </label>
        <textarea
          id="edit-post-body"
          className="field__input field__input--area post-composer__text"
          dir="auto"
          rows={5}
          maxLength={MAX_POST_CHARS}
          placeholder={t("posts.prompt")}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </div>
      <button className="button button--primary button--block" disabled={edit.isPending}>
        {t("me.save")}
      </button>
    </form>
  );
}
