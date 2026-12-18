import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useDeletePost, usePost } from "../api/posts";
import { useSession } from "../api/session";
import { Comments } from "../components/Comments";
import { PostCard } from "../components/PostCard";
import { useI18n } from "../i18n";

export function PostPage() {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { data: user } = useSession();
  const post = usePost(id);
  const deletePost = useDeletePost(id);
  const [confirming, setConfirming] = useState(false);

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

        {post.data && <Comments postId={id} />}
      </section>
    </>
  );
}
