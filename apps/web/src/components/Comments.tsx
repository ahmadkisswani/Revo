import { ExpressionSheet } from "./ExpressionSheet";
import { MessageBar } from "./MessageBar";
import { insertAtCursor } from "../lib/text";
import { ReportSheet } from "./ReportSheet";
import { MAX_COMMENT_CHARS, splitTags, type PostComment } from "@revo/contracts";
import { MoreMenu } from "./MoreMenu";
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
import { textDir } from "../lib/bidi";
import { timeAgo } from "../lib/time";
import { requestErrors } from "../pages/form-errors";
import { Icon } from "./Icon";
import { Avatar } from "./Avatar";

/**
 * Shows @mentions in a comment as highlighted words. Each @mention and #tag is its own island with
 * the direction of its word (ADR 0071), so Arabic around it can't draw "@ahmad_k" as "ahmad_k@".
 */
export function WithMentions({ text }: { text: string }) {
  const parts = text.split(/(@[a-z0-9_.]+)/gi);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("@") ? (
          <span key={i} className="mention" dir={textDir(part) ?? "auto"}>
            {part}
          </span>
        ) : (
          <Fragment key={i}>
            {splitTags(part).map((piece, k) =>
              piece.tag ? (
                <span key={k} dir={textDir(piece.tag) ?? "auto"}>
                  {piece.text}
                </span>
              ) : (
                piece.text
              ),
            )}
          </Fragment>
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
            comment.pinned && (
              <span className="comment__pinned">
                <Icon name="pin" size={14} />
                {t("comments.pinned")}
              </span>
            )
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
                // Text with no letters (only emoji) follows the page direction.
                <p dir={textDir(comment.body)}>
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
          {/* Less common actions in the "⋯" menu: edit, pin, report, delete (asks first). */}
          <span className="comment__more">
            <MoreMenu
              label={t("comments.more").replace("{name}", comment.author.name)}
              items={[
                ...(comment.canEdit && !editing
                  ? [{ label: t("comments.edit"), onSelect: () => setEditing(true) }]
                  : []),
                ...(canPin && !comment.parentId && !comment.best
                  ? [
                      {
                        label: comment.pinned ? t("comments.unpin") : t("comments.pin"),
                        onSelect: () => pin.mutate(comment.pinned ? null : comment.id),
                      },
                    ]
                  : []),
                ...(!comment.canEdit
                  ? [{ label: t("report.report"), onSelect: () => setReporting(true) }]
                  : []),
                ...(comment.canDelete
                  ? [
                      {
                        label: t("posts.deleteComment"),
                        danger: true,
                        onSelect: () => window.confirm(t("comments.deleteSure")) && remove.mutate(comment.id),
                      },
                    ]
                  : []),
              ]}
            />
          </span>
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
export function Comments({
  postId,
  question = false,
  count,
}: {
  postId: string;
  question?: boolean;
  /** How many comments the post has (from the post), shown beside the heading. */
  count?: number;
}) {
  const { t, error } = useI18n();
  const comments = useComments(postId);
  const add = useAddComment(postId);
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<PostComment | null>(null);
  const [mentions, setMentions] = useState<{ id: string; username: string }[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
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
      <h2 id="comments-heading" className="comments__title">
        {t("posts.comments")}
        {!!count && <span className="comments__count"> · {count}</span>}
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
        {picking && (
          <ExpressionSheet
            onClose={() => setPicking(false)}
            onEmoji={(emoji) => {
              const next = insertAtCursor(box.current, body, emoji);
              setBody(next.value);
              requestAnimationFrame(() => box.current?.setSelectionRange(next.caret, next.caret));
            }}
            onGif={(gif) => void onSubmit(null, gif.id)}
          />
        )}
        <MessageBar
          box={box}
          value={body}
          onChange={setBody}
          placeholder={replyTo ? t("comments.writeReply") : t("posts.writeComment")}
          label={t("posts.writeComment")}
          maxLength={MAX_COMMENT_CHARS}
          canSend={!!body.trim()}
          sending={add.isPending}
          onExpressions={() => setPicking(true)}
        />
      </form>
    </section>
  );
}
