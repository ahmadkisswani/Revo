import { useState } from "react";
import { ShareSheet } from "./ShareSheet";
import { PostText } from "./PostText";
import { useViewTime } from "../lib/useViewTime";
import type { Post } from "@revo/contracts";
import { Link } from "react-router";
import { useToggleLike } from "../api/posts";
import { useI18n } from "../i18n";
import { timeAgo } from "../lib/time";
import { Gallery } from "./Gallery";
import { Icon } from "./Icon";
import { Avatar } from "./Avatar";

/** One post in the feed or on its own page: who, when, words, photos, likes and comments. */
export function PostCard({
  post,
  linkToPost = true,
  trackViews = false,
}: {
  post: Post;
  linkToPost?: boolean;
  /** Report time on screen for For you (feed lists only). */
  trackViews?: boolean;
}) {
  const { t, language } = useI18n();
  const seen = useViewTime<HTMLElement>(post.id, trackViews);
  const like = useToggleLike();
  const [sharing, setSharing] = useState(false);
  const photos = post.photoUrls.length > 0 ? post.photoUrls : post.car?.photoUrl ? [post.car.photoUrl] : [];
  const commentsLabel = `${t("posts.comments")}: ${post.commentCount}`;

  return (
    <article ref={seen} className="post" aria-labelledby={`post-${post.id}`}>
      <header className="post__head">
        <Link to={`/people/${post.author.id}`} className="avatar-link" tabIndex={-1} aria-hidden="true">
          <Avatar id={post.author.id} name={post.author.name} url={post.author.avatarUrl} size="small" />
        </Link>
        <span className="post__who">
          <Link to={`/people/${post.author.id}`} className="post__author" id={`post-${post.id}`} dir="auto">
            {post.author.name}
          </Link>
          <span className="post__meta">
            {timeAgo(post.createdAt, language)}
            {post.editedAt && ` · ${t("posts.edited")}`}
          </span>
        </span>
        {post.question && (
          <span className={`q-badge${post.answerId ? " q-badge--done" : ""}`}>
            {post.answerId ? t("ask.answered") : t("ask.question")}
            {post.topic && ` · ${post.topic}`}
          </span>
        )}
      </header>

      {post.kind === "car_added" ? (
        <p className="post__body">
          {t("posts.carAdded")} <strong dir="auto">{post.car?.title}</strong>
        </p>
      ) : (
        post.body && (
          <p className="post__body" dir="auto">
            <PostText text={post.body} />
          </p>
        )
      )}
      {post.kind === "post" && post.car && (
        <Link to={`/cars/${post.car.id}`} className="post__car">
          <Icon name="car" size={16} />
          <span dir="auto">{post.car.title}</span>
        </Link>
      )}

      {photos.length > 0 && (
        <Gallery
          urls={photos}
          fallback="car"
          priority={!linkToPost}
          // Double tap a photo: like it, or take the like back if it's already liked.
          onDoubleTap={() => {
            like.mutate(post);
            return post.likedByMe ? "unliked" : "liked";
          }}
        />
      )}

      <footer className="post__actions">
        <button
          type="button"
          className={`post__action${post.likedByMe ? " is-liked" : ""}`}
          aria-pressed={post.likedByMe}
          aria-label={`${t(post.likedByMe ? "posts.unlike" : "posts.like")} · ${post.likeCount}`}
          onClick={() => like.mutate(post)}
        >
          <Icon name="heart" size={22} />
          <span>{post.likeCount}</span>
        </button>
        {linkToPost ? (
          <Link to={`/posts/${post.id}`} className="post__action" aria-label={commentsLabel}>
            <Icon name="comment" size={22} />
            <span>{post.commentCount}</span>
          </Link>
        ) : (
          <span className="post__action" aria-label={commentsLabel}>
            <Icon name="comment" size={22} />
            <span>{post.commentCount}</span>
          </span>
        )}
        <button
          type="button"
          className="post__action post__action--share"
          aria-label={t("share.title")}
          onClick={() => setSharing(true)}
        >
          <Icon name="send" size={22} />
        </button>
        {sharing && (
          <ShareSheet
            kind="post"
            id={post.id}
            title={post.body?.slice(0, 80) || post.author.name}
            onClose={() => setSharing(false)}
          />
        )}
      </footer>
    </article>
  );
}
