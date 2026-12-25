import type { PublicPost } from "@revo/contracts";
import { Link } from "react-router";
import { usePublicPost } from "../api/public";
import { Avatar } from "../components/Avatar";
import { Gallery } from "../components/Gallery";
import { useI18n } from "../i18n";
import { timeAgo } from "../lib/time";
import { NotAvailable, PublicLoading } from "./PublicPage";

/** One post as a visitor sees it: no comments, no buttons that need an account. */
export function PublicPostCard({ post, heading = false }: { post: PublicPost; heading?: boolean }) {
  const { language, t, tn } = useI18n();
  const Name = heading ? "h1" : "span";
  return (
    <article className="public-post">
      <header className="public-post__head">
        <Avatar id={post.author.id} name={post.author.displayName} url={post.author.avatarUrl} />
        <span className="public-post__who">
          <Link to={`/people/${post.author.id}`} className="public-post__author">
            <Name className="public-post__name">
              <bdi>{post.author.displayName}</bdi>
            </Name>
          </Link>
          <span className="public-post__meta">
            <bdi dir="ltr">@{post.author.username}</bdi> · {timeAgo(post.createdAt, language)}
          </span>
        </span>
      </header>
      {post.kind === "car_added" && post.car ? (
        <p className="public-post__body">
          {t("posts.carAdded")}{" "}
          <strong>
            <bdi>{post.car.title}</bdi>
          </strong>
        </p>
      ) : (
        post.body && (
          <p className="public-post__body" dir="auto">
            {post.body}
          </p>
        )
      )}
      {post.photoUrls.length > 0 && <Gallery urls={post.photoUrls} fallback="car" priority={heading} />}
      {post.car && post.kind !== "car_added" && (
        <p className="public-post__car">
          <bdi>{post.car.title}</bdi>
        </p>
      )}
      <footer className="public-post__stats">
        <span>{tn("public.likes", post.likeCount)}</span>
        <span>{tn("public.comments", post.commentCount)}</span>
        {!heading && (
          <Link to={`/posts/${post.id}`} className="public-post__open">
            {t("public.openPost")}
          </Link>
        )}
      </footer>
    </article>
  );
}

export function PublicPostPage({ id }: { id: string }) {
  const post = usePublicPost(id);
  if (post.isPending) return <PublicLoading />;
  if (!post.data) return <NotAvailable />;
  return <PublicPostCard post={post.data} heading />;
}
