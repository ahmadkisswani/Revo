import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { MAX_COMMENT_CHARS } from "@revo/contracts";
import { useAddComment, useComments, useDeleteComment, useDeletePost, usePost } from "../api/posts";
import { useSession } from "../api/session";
import { PostCard } from "../components/PostCard";
import { useI18n } from "../i18n";
import { timeAgo } from "../lib/time";
import { requestErrors } from "./form-errors";

export function PostPage() {
  const { t, error, language } = useI18n();
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { data: user } = useSession();
  const post = usePost(id);
  const comments = useComments(id);
  const addComment = useAddComment(id);
  const deleteComment = useDeleteComment(id);
  const deletePost = useDeletePost(id);
  const [body, setBody] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const items = comments.data?.pages.flatMap((page) => page.items) ?? [];

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!body.trim()) return;
    setProblem(null);
    try {
      await addComment.mutateAsync(body.trim());
      setBody("");
    } catch (failure) {
      setProblem(Object.values(requestErrors(failure))[0] ?? "generic");
    }
  }

  return (
    <>
      <header className="topbar">
        <Link to="/home" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">{t("posts.post")}</h1>
        <span aria-hidden="true" />
      </header>
      <section className="page__body">
        {post.isPending && <div className="skeleton post post--skeleton" aria-busy="true" />}
        {post.isError && <p className="notice">{t("posts.notFound")}</p>}
        {post.data && <PostCard post={post.data} linkToPost={false} />}

        {post.data && post.data.author.id === user?.id && post.data.kind === "post" && (
          <div className="row">
            {!confirming ? (
              <button
                type="button"
                className="button button--quiet button--small"
                onClick={() => setConfirming(true)}
              >
                {t("posts.delete")}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="button button--danger button--small"
                  disabled={deletePost.isPending}
                  onClick={() =>
                    deletePost.mutate(undefined, { onSuccess: () => navigate("/home", { replace: true }) })
                  }
                >
                  {t("posts.deleteYes")}
                </button>
                <button type="button" className="button button--small" onClick={() => setConfirming(false)}>
                  {t("app.cancel")}
                </button>
              </>
            )}
          </div>
        )}

        {post.data && (
          <section aria-labelledby="comments-heading" className="comments">
            <h2 id="comments-heading" className="section-head__title">
              {t("posts.comments")}
            </h2>
            {comments.isSuccess && items.length === 0 && (
              <p className="field__hint">{t("posts.noComments")}</p>
            )}
            <ul className="comment-list">
              {items.map((comment) => (
                <li key={comment.id} className="comment">
                  <span className="avatar avatar--small" aria-hidden="true">
                    {comment.author.name.slice(0, 1).toUpperCase()}
                  </span>
                  <div className="comment__bubble">
                    <span className="comment__top">
                      <Link to={`/people/${comment.author.id}`} className="post__author" dir="auto">
                        {comment.author.name}
                      </Link>
                      <span className="post__meta">{timeAgo(comment.createdAt, language)}</span>
                    </span>
                    <p dir="auto">{comment.body}</p>
                    {comment.canDelete && (
                      <button
                        type="button"
                        className="comment__delete"
                        disabled={deleteComment.isPending}
                        onClick={() => deleteComment.mutate(comment.id)}
                      >
                        {t("posts.deleteComment")}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {comments.hasNextPage && (
              <button type="button" className="button button--block" onClick={() => comments.fetchNextPage()}>
                {t("market.more")}
              </button>
            )}
            <form className="comment-form" onSubmit={onSubmit}>
              {problem && (
                <p className="field__error" role="alert">
                  {error(problem)}
                </p>
              )}
              <div className="composer__row">
                <textarea
                  className="field__input composer__input"
                  dir="auto"
                  rows={1}
                  maxLength={MAX_COMMENT_CHARS}
                  value={body}
                  placeholder={t("posts.writeComment")}
                  aria-label={t("posts.writeComment")}
                  onChange={(event) => setBody(event.target.value)}
                />
                <button className="button button--primary" disabled={addComment.isPending || !body.trim()}>
                  {t("market.send")}
                </button>
              </div>
            </form>
          </section>
        )}
      </section>
    </>
  );
}
