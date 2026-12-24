import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { useReply, useThread } from "../api/market";
import { useI18n } from "../i18n";
import { requestErrors } from "./form-errors";

export function Thread() {
  const { t, error, language } = useI18n();
  const { id = "" } = useParams();
  const thread = useThread(id);
  const reply = useReply(id);
  const [body, setBody] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const time = new Intl.DateTimeFormat(language === "ar" ? "ar-JO-u-nu-latn" : "en", { timeStyle: "short" });
  const count = thread.data?.messages.length ?? 0;

  // Braces matter: newer browsers return a Promise from scrollIntoView, and React would treat it as a cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [count]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = body.trim();
    if (!text) return;
    setProblem(null);
    try {
      await reply.mutateAsync(text);
      setBody("");
    } catch (failure) {
      setProblem(Object.values(requestErrors(failure))[0] ?? "generic");
    }
  }

  const conversation = thread.data?.conversation;

  return (
    <div className="thread">
      <header className="topbar">
        <Link to="/inbox" className="topbar__back">
          {t("app.back")}
        </Link>
        {conversation && (
          <div className="thread__who">
            <strong dir="auto">{conversation.with.name || t("chat.deletedAccount")}</strong>
            <Link to={`/market/${conversation.listingId}`} dir="auto">
              {conversation.listingTitle}
            </Link>
          </div>
        )}
        <span aria-hidden="true" />
      </header>
      {thread.isError && (
        <div className="page__body">
          <p className="notice">{t("inbox.notFound")}</p>
        </div>
      )}
      <ol className="bubbles" aria-live="polite">
        {thread.data?.messages.map((message) => (
          <li key={message.id} className={`bubble${message.fromMe ? " bubble--mine" : ""}`}>
            <span dir="auto">{message.body}</span>
            <time dateTime={message.createdAt}>{time.format(new Date(message.createdAt))}</time>
          </li>
        ))}
      </ol>
      <div ref={end} />
      {thread.isSuccess && (
        <form className="composer" onSubmit={onSubmit}>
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
              maxLength={1000}
              value={body}
              placeholder={t("inbox.write")}
              aria-label={t("inbox.write")}
              onChange={(event) => setBody(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <button className="button button--primary" disabled={reply.isPending || !body.trim()}>
              {t("market.send")}
            </button>
          </div>
          <p className="safety">{t("market.safety")}</p>
        </form>
      )}
    </div>
  );
}
