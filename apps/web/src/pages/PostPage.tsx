import { MoreMenu } from "../components/MoreMenu";
import { ReportSheet } from "../components/ReportSheet";
import { recordView } from "../api/foryou";
import { useEffect, useState } from "react";
import { useSimilarPosts } from "../api/search";
import { Link, useNavigate, useParams } from "react-router";
import { useDeletePost, usePost } from "../api/posts";
import { Comments } from "../components/Comments";
import { PostCard } from "../components/PostCard";
import { useI18n } from "../i18n";

export function PostPage() {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const post = usePost(id);
  // Opening a post says you're interested (For you).
  useEffect(() => recordView(id, 0, true), [id]);
  const deletePost = useDeletePost(id);
  const [reporting, setReporting] = useState(false);

  return (
    <>
      <header className="topbar">
        <Link to="/home" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">{t("posts.post")}</h1>
        {post.data && (!post.data.mine || post.data.canEdit || post.data.canDelete) ? (
          <MoreMenu
            label={t("profile.more")}
            items={[
              ...(post.data.mine
                ? []
                : [{ label: t("report.report"), danger: true, onSelect: () => setReporting(true) }]),
              ...(post.data.canEdit
                ? [{ label: t("posts.editPost"), onSelect: () => navigate(`/posts/${id}/edit`) }]
                : []),
              ...(post.data.canDelete
                ? [
                    {
                      label: t("posts.delete"),
                      danger: true,
                      onSelect: () =>
                        window.confirm(t("posts.deleteSure")) &&
                        deletePost.mutate(undefined, {
                          onSuccess: () => navigate("/home", { replace: true }),
                        }),
                    },
                  ]
                : []),
            ]}
          />
        ) : (
          <span aria-hidden="true" />
        )}
      </header>
      <section className="page__body">
        {post.isPending && <div className="skeleton post post--skeleton" aria-busy="true" />}
        {post.isError && <p className="notice">{t("posts.notFound")}</p>}
        {post.data && <PostCard post={post.data} linkToPost={false} />}

        {reporting && (
          <ReportSheet target={{ kind: "post", targetId: id }} onClose={() => setReporting(false)} />
        )}
        {post.data && <Comments postId={id} question={!!post.data.question} count={post.data.commentCount} />}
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
