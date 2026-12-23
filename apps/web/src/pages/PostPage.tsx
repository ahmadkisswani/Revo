import { MoreMenu } from "../components/MoreMenu";
import { ReportSheet } from "../components/ReportSheet";
import { recordView } from "../api/foryou";
import { useEffect, useState } from "react";
import { useSimilarPosts } from "../api/search";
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
  // Opening a post says you're interested (For you).
  useEffect(() => recordView(id, 0, true), [id]);
  const deletePost = useDeletePost(id);
  const [confirming, setConfirming] = useState(false);
  const [reporting, setReporting] = useState(false);

  return (
    <>
      <header className="topbar">
        <Link to="/home" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">{t("posts.post")}</h1>
        {post.data && user && post.data.author.id !== user.id ? (
          <MoreMenu
            label={t("profile.more")}
            items={[{ label: t("report.report"), danger: true, onSelect: () => setReporting(true) }]}
          />
        ) : (
          <span aria-hidden="true" />
        )}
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

        {reporting && (
          <ReportSheet target={{ kind: "post", targetId: id }} onClose={() => setReporting(false)} />
        )}
        {post.data && <Comments postId={id} question={!!post.data.question} />}
        {post.data && <MoreLikeThis postId={id} />}
      </section>
    </>
  );
}

/** "More like this": posts with the closest meaning (ADR 0017). Hidden when there are none. */
function MoreLikeThis({ postId }: { postId: string }) {
  const { t } = useI18n();
  const similar = useSimilarPosts(postId);
  if (!similar.data?.length) return null;
  return (
    <section className="search-section" aria-label={t("search.similar")}>
      <h2 className="search-section__title">{t("search.similar")}</h2>
      <div className="feed">
        {similar.data.map((post) => (
          <PostCard key={post.id} post={post} />
        ))}
      </div>
    </section>
  );
}
