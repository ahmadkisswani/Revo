import { EmojiPicker, insertAtCursor } from "./EmojiPicker";
import { GifPicker } from "./GifPicker";
import { ReportSheet } from "./ReportSheet";
import { MAX_COMMENT_CHARS, type PostComment } from "@revo/contracts";
import { Fragment, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { usePeopleSearch } from "../api/people";
import {
  useAddComment,
  useComments,
  useDeleteComment,
  useMarkAnswer,
  useEditComment,
  usePinComment,
  useToggleCommentLike,
} from "../api/posts";
import { useI18n } from "../i18n";
import { timeAgo } from "../lib/time";
import { requestErrors } from "../pages/form-errors";
import { Icon } from "./Icon";
import { Avatar } from "./Avatar";

/** Shows @mentions in a comment as highlighted words. */
function WithMentions({ text }: { text: string }) {
  const parts = text.split(/(@[a-z0-9_.]+)/gi);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("@") ? (
          <span key={i} className="mention">
            {part}
          </span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

interface Actions {
  postId: string;
  canPin: boolean;
  /** The post is a question: its author can mark the best answer (ADR 0033). */
  question: boolean;
  onReply: (comment: PostComment) => void;
}

function CommentItem({ comment, postId, canPin, question, onReply }: { comment: PostComment } & Actions) {
  const markAnswer = useMarkAnswer(postId);
  const { t, error, language } = useI18n();
  const like = useToggleCommentLike(postId);
  const edit = useEditComment(postId);
  const remove = useDeleteComment(postId);
  const pin = usePinComment(postId);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [reporting, setReporting] = useState(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await edit.mutateAsync({ id: comment.id, body: draft.trim() });
      setEditing(false);
      setProblem(null);
    } catch (failure) {
      setProblem(Object.values(requestErrors(failure))[0] ?? "generic");
    }
  }

  return (
    <li className={`comment${comment.parentId ? " comment--reply" : ""}`}>
      <Link to={`/people/${comment.author.id}`} className="avatar-link" tabIndex={-1} aria-hidden="true">
        <Avatar
          id={comment.author.id}
          name={comment.author.name}
          url={comment.author.avatarUrl}
          size="small"
        />
      </Link>
      <div className="comment__main">
        <div className={`comment__bubble${comment.pinned ? " comment__bubble--pinned" : ""}`}>
          {comment.best ? (
            <span className="comment__best">{t("ask.best")}</span>
          ) : (
            comment.pinned && <span className="comment__pinned">{t("comments.pinned")}</span>
          )}
          <span className="comment__top">
            <Link to={`/people/${comment.author.id}`} className="post__author" dir="auto">
              {comment.author.name}
            </Link>
            <span className="post__meta">
              {timeAgo(comment.createdAt, language)}
              {comment.editedAt && ` · ${t("posts.edited")}`}
            </span>
          </span>
          {editing ? (
            <form onSubmit={save} className="stack stack--tight">
              <textarea
                className="field__input field__input--area"
                dir="auto"
                rows={2}
                maxLength={MAX_COMMENT_CHARS}
                value={draft}
                aria-label={t("comments.edit")}
                onChange={(event) => setDraft(event.target.value)}
              />
              {problem && <p className="field__error">{error(problem)}</p>}
              <span className="row">
                <button
                  className="button button--primary button--small"
                  disabled={edit.isPending || !draft.trim()}
                >
                  {t("me.save")}
                </button>
                <button type="button" className="button button--small" onClick={() => setEditing(false)}>
                  {t("app.cancel")}
                </button>
              </span>
            </form>
          ) : (
            <>
              {comment.body && (
                <p dir="auto">
                  <WithMentions text={comment.body} />
                </p>
              )}
              {comment.gif && (
                <img
                  className="gif-inline"
                  src={comment.gif.url}
                  alt="GIF"
                  loading="lazy"
                  decoding="async"
                  width={comment.gif.width}
                  height={comment.gif.height}
                />
              )}
            </>
          )}
        </div>
        <div className="comment__actions">
          <button
            type="button"
            className={comment.likedByMe ? "is-liked" : undefined}
            aria-pressed={comment.likedByMe}
            onClick={() => like.mutate(comment)}
          >
            {t("posts.like")}
            {comment.likeCount > 0 && ` · ${comment.likeCount}`}
          </button>
          <button type="button" onClick={() => onReply(comment)}>
            {t("comments.reply")}
          </button>
          {comment.canEdit && !editing && (
            <button type="button" onClick={() => setEditing(true)}>
              {t("comments.edit")}
            </button>
          )}
          {question && canPin && !comment.parentId && !comment.canEdit && (
            <button
              type="button"
              className={comment.best ? "is-liked" : undefined}
              aria-pressed={!!comment.best}
              disabled={markAnswer.isPending}
              onClick={() => markAnswer.mutate(comment.best ? null : comment.id)}
            >
              {comment.best ? t("ask.unmark") : t("ask.mark")}
            </button>
          )}
          {canPin && !comment.parentId && !comment.best && (
            <button type="button" onClick={() => pin.mutate(comment.pinned ? null : comment.id)}>
              {comment.pinned ? t("comments.unpin") : t("comments.pin")}
            </button>
          )}
          {!comment.canEdit && (
            <button type="button" onClick={() => setReporting(true)}>
              {t("report.report")}
            </button>
          )}
          {comment.canDelete &&
            (confirming ? (
              <>
                <button type="button" className="is-danger" onClick={() => remove.mutate(comment.id)}>
                  {t("posts.deleteYes")}
                </button>
                <button type="button" onClick={() => setConfirming(false)}>
                  {t("app.cancel")}
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setConfirming(true)}>
                {t("posts.deleteComment")}
              </button>
            ))}
        </div>
        {reporting && (
          <ReportSheet
            target={{ kind: "comment", targetId: comment.id, parentId: postId }}
            onClose={() => setReporting(false)}
          />
        )}
        {comment.replies.length > 0 && (
          <ul className="comment-list comment-list--replies">
            {comment.replies.map((reply) => (
              <CommentItem
                key={reply.id}
                comment={reply}
                postId={postId}
                canPin={canPin}
                question={question}
                onReply={onReply}
              />
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}

/** The word being typed after "@", if any. */
const mentionQuery = (text: string) => /(?:^|\s)@([\p{L}\p{N}_.]{1,30})$/u.exec(text)?.[1] ?? "";

/** Comments with replies, likes, pin, edit and delete, and a box that suggests @mentions. */
export function Comments({ postId, question = false }: { postId: string; question?: boolean }) {
  const { t, error } = useI18n();
  const comments = useComments(postId);
  const add = useAddComment(postId);
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<PostComment | null>(null);
  const [mentions, setMentions] = useState<{ id: string; username: string }[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [picking, setPicking] = useState<"emoji" | "gif" | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const query = mentionQuery(body);
  const suggestions = usePeopleSearch(query);
  const pages = comments.data?.pages ?? [];
  const items = pages.flatMap((page) => page.items);
  const canPin = pages[0]?.canPin ?? false;

  const startReply = (comment: PostComment) => {
    setReplyTo(comment);
    box.current?.focus();
  };

  const pick = (person: { id: string; username: string }) => {
    setBody((current) => current.replace(/@[\p{L}\p{N}_.]*$/u, `@${person.username} `));
    setMentions((current) => [...current.filter((m) => m.id !== person.id), person]);
    box.current?.focus();
  };

  async function onSubmit(event: FormEvent<HTMLFormElement> | null, gif?: string) {
    event?.preventDefault();
    const text = body.trim();
    if (!text && !gif) return;
    setProblem(null);
    try {
      await add.mutateAsync({
        body: text,
        gif,
        parentId: replyTo?.id,
        // Only people whose @name is still in the text.
        mentions: mentions.filter((m) => text.includes(`@${m.username}`)).map((m) => m.id),
      });
      setBody("");
      setReplyTo(null);
      setMentions([]);
    } catch (failure) {
      setProblem(Object.values(requestErrors(failure))[0] ?? "generic");
    }
  }

  return (
    <section aria-labelledby="comments-heading" className="comments">
      <h2 id="comments-heading" className="section-head__title">
        {t("posts.comments")}
      </h2>
      {comments.isSuccess && items.length === 0 && <p className="field__hint">{t("posts.noComments")}</p>}
      <ul className="comment-list">
        {items.map((comment) => (
          <CommentItem
            key={comment.id}
            comment={comment}
            postId={postId}
            canPin={canPin}
            question={question}
            onReply={startReply}
          />
        ))}
      </ul>
      {comments.hasNextPage && (
        <button type="button" className="button button--block" onClick={() => comments.fetchNextPage()}>
          {t("market.more")}
        </button>
      )}
      <form className="comment-form" onSubmit={onSubmit}>
        {replyTo && (
          <p className="comment-form__replying">
            <Icon name="comment" size={16} />
            <span dir="auto">
              {t("comments.replyingTo")} {replyTo.author.name}
            </span>
            <button type="button" aria-label={t("app.cancel")} onClick={() => setReplyTo(null)}>
              ×
            </button>
          </p>
        )}
        {query && (suggestions.data?.length ?? 0) > 0 && (
          <ul className="mention-list" role="listbox" aria-label={t("comments.mention")}>
            {suggestions.data!.map((person) => (
              <li key={person.id}>
                <button type="button" role="option" aria-selected="false" onClick={() => pick(person)}>
                  <Avatar id={person.id} name={person.displayName} size="small" />
                  <span dir="auto">{person.displayName}</span>
                  <span className="post__meta" dir="ltr">
                    @{person.username}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {problem && (
          <p className="field__error" role="alert">
            {error(problem)}
          </p>
        )}
        {picking === "emoji" && (
          <EmojiPicker
            onClose={() => setPicking(null)}
            onPick={(emoji) => {
              const next = insertAtCursor(box.current, body, emoji);
              setBody(next.value);
              requestAnimationFrame(() => box.current?.setSelectionRange(next.caret, next.caret));
            }}
          />
        )}
        {picking === "gif" && (
          <GifPicker
            onClose={() => setPicking(null)}
            onPick={(gif) => {
              setPicking(null);
              void onSubmit(null, gif.id);
            }}
          />
        )}
        <div className="composer__row">
          <button
            type="button"
            className="composer__tool"
            aria-label={t("emoji.title")}
            aria-expanded={picking === "emoji"}
            onClick={() => setPicking(picking === "emoji" ? null : "emoji")}
          >
            <Icon name="smile" size={22} />
          </button>
          <button
            type="button"
            className="composer__tool"
            aria-label={t("gif.title")}
            onClick={() => setPicking("gif")}
          >
            <Icon name="gif" size={22} />
          </button>
          <textarea
            ref={box}
            className="field__input composer__input"
            dir="auto"
            rows={1}
            maxLength={MAX_COMMENT_CHARS}
            value={body}
            placeholder={replyTo ? t("comments.writeReply") : t("posts.writeComment")}
            aria-label={t("posts.writeComment")}
            onChange={(event) => setBody(event.target.value)}
          />
          <button className="button button--primary" disabled={add.isPending || !body.trim()}>
            {t("market.send")}
          </button>
        </div>
      </form>
    </section>
  );
}
