import { SharedCard } from "../components/SharedCard";
import { voiceFormat } from "../lib/voiceFormat";
import { ExpressionSheet } from "../components/ExpressionSheet";
import { MessageBar } from "../components/MessageBar";
import { insertAtCursor } from "../lib/text";
import { MoreMenu } from "../components/MoreMenu";
import { ReportSheet } from "../components/ReportSheet";
import { MAX_CHAT_PHOTOS, MAX_CHAT_TEXT, MAX_VOICE_MS } from "@revo/contracts";
import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { useChat, useChatAction, useReact, useSendChat, useUnsend } from "../api/chats";
import { PhotoViewer } from "../components/PhotoViewer";
import { MessageActions, longPress } from "../components/MessageActions";
import { VoiceNote } from "../components/VoiceNote";
import { voicePeaks } from "../lib/peaks";
import { useSession } from "../api/session";
import { Avatar } from "../components/Avatar";
import { RetryImage } from "../components/RetryImage";
import { useI18n } from "../i18n";
import { requestErrors } from "./form-errors";

/** Records a voice note with the microphone, up to 2 minutes (it stops by itself). */
function useRecorder(onDone: (blob: Blob, ms: number, peaks?: number[]) => void) {
  const recorder = useRef<MediaRecorder | null>(null);
  const [recording, setRecording] = useState(false);
  const [denied, setDenied] = useState(false);
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const media = new MediaRecorder(stream, voiceFormat());
      const chunks: Blob[] = [];
      const began = performance.now();
      media.ondataavailable = (event) => chunks.push(event.data);
      media.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        const ms = Math.min(performance.now() - began, MAX_VOICE_MS);
        if (ms > 500) {
          const blob = new Blob(chunks, { type: media.mimeType });
          // The waveform is worked out here, on the phone (ADR 0037).
          void voicePeaks(blob).then((peaks) => onDone(blob, ms, peaks));
        }
      };
      media.start();
      recorder.current = media;
      setRecording(true);
      setTimeout(() => media.state === "recording" && media.stop(), MAX_VOICE_MS);
    } catch {
      setDenied(true);
    }
  };
  const stop = () => recorder.current?.state === "recording" && recorder.current.stop();
  return { recording, denied, start, stop };
}

const HOUR = 3_600_000;

/** A private chat (ADR 0029): text, up to 4 photos, voice notes; "Seen"; accept or decline a request. */
export function ChatPage() {
  const { id = "" } = useParams();
  const { t, error, language } = useI18n();
  const { data: me } = useSession();
  const chat = useChat(id);
  const [reporting, setReporting] = useState(false);
  const [acting, setActing] = useState<{ id: string; at: DOMRect } | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [reportingMessage, setReportingMessage] = useState<string | null>(null);
  const [away, setAway] = useState(false);
  const [picking, setPicking] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const action = useChatAction(id);
  const react = useReact(id, me?.id);
  const unsend = useUnsend(id);
  const send = useSendChat(id);
  const [body, setBody] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const end = useRef<HTMLDivElement>(null);
  const recorder = useRecorder((blob, ms, peaks) =>
    send.mutate({ body: "", photos: [], voice: { blob, ms, peaks } }),
  );
  const locale = language === "ar" ? "ar-JO-u-nu-latn" : "en";
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short" });
  const day = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" });
  const items = chat.data?.items ?? [];
  const info = chat.data?.chat;

  // Reading the chat marks it read (for the other person's "Seen") and scrolls to the newest.
  const last = items.at(-1)?.id;
  useEffect(() => {
    if (!last) return;
    end.current?.scrollIntoView({ block: "end" });
    if (info?.unread) action.mutate("read");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!body.trim() && photos.length === 0) return;
    send.mutate({ body, photos }, { onSuccess: () => (setBody(""), setPhotos([])) });
  };
  // The page scrolls as a whole: show "jump to newest" once you're well above the end.
  useEffect(() => {
    const check = () =>
      setAway(document.documentElement.scrollHeight - window.scrollY - window.innerHeight > 600);
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, []);
  const dayTime = (iso: string) => {
    const at = new Date(iso);
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    const sameDay = at.toDateString() === today.toDateString();
    const isYesterday = at.toDateString() === yesterday.toDateString();
    const clock = time.format(at);
    if (sameDay) return clock;
    if (isYesterday) return `${t("chat.yesterday")} ${clock}`;
    return `${day.format(at)} ${clock}`;
  };
  const lastMine = [...items].reverse().find((m) => m.senderId === me?.id);
  const seen = lastMine && chat.data?.otherReadAt && chat.data.otherReadAt >= lastMine.createdAt;

  return (
    <div className="thread">
      <header className="topbar">
        <Link to="/inbox" className="topbar__back">
          {t("app.back")}
        </Link>
        {info && (
          <Link to={`/people/${info.with.id}`} className="thread__who chat__who">
            <Avatar id={info.with.id} name={info.with.name} url={info.with.avatarUrl} size="small" />
            <strong dir="auto">{info.with.name}</strong>
          </Link>
        )}
        {info ? (
          <MoreMenu
            label={t("profile.more")}
            items={[{ label: t("report.report"), danger: true, onSelect: () => setReporting(true) }]}
          />
        ) : (
          <span aria-hidden="true" />
        )}
      </header>
      {reporting && info && (
        <ReportSheet
          target={{ kind: "person", targetId: info.with.id }}
          onClose={() => setReporting(false)}
        />
      )}
      {chat.isError && (
        <div className="page__body">
          <p className="notice">{t("inbox.notFound")}</p>
        </div>
      )}
      {info?.needsAnswer && (
        <div className="chat__request" role="region" aria-label={t("chat.requestTitle")}>
          <p>{t("chat.requestText").replace("{name}", info.with.name)}</p>
          <div className="chat__request-actions">
            <button
              type="button"
              className="button button--signal button--small"
              onClick={() => action.mutate("accept")}
            >
              {t("chat.accept")}
            </button>
            <button type="button" className="button button--small" onClick={() => action.mutate("decline")}>
              {t("chat.decline")}
            </button>
          </div>
        </div>
      )}
      <ol className="bubbles" aria-live="polite">
        {items.map((message, i) => {
          const mine = message.senderId === me?.id;
          const prev = items[i - 1];
          const next = items[i + 1];
          // A new time line after an hour's gap (or the first message).
          const gap = !prev || Date.parse(message.createdAt) - Date.parse(prev.createdAt) > HOUR;
          const sameAsPrev = !!prev && !gap && prev.senderId === message.senderId;
          const nextGap = !next || Date.parse(next.createdAt) - Date.parse(message.createdAt) > HOUR;
          const lastOfGroup = nextGap || next?.senderId !== message.senderId;
          const reactions = message.reactions ?? [];
          const mineReaction = reactions.find((r) => r.accountId === me?.id)?.emoji ?? null;
          const press = longPress((at) => setActing({ id: message.id, at }));
          const text = message.body === "[removed]" ? "" : message.body;
          return (
            <Fragment key={message.id}>
              {gap && <li className="bubbles__time">{dayTime(message.createdAt)}</li>}
              <li
                className={`msg${mine ? " msg--mine" : ""}${sameAsPrev ? " msg--cont" : ""}${lastOfGroup ? " msg--last" : ""}`}
              >
                {!mine && (
                  <span className="msg__face" aria-hidden="true">
                    {lastOfGroup && info && (
                      <Avatar
                        id={info.with.id}
                        name={info.with.name}
                        url={info.with.avatarUrl}
                        size="small"
                      />
                    )}
                  </span>
                )}
                <div className={`msg__stack${acting?.id === message.id ? " is-lifted" : ""}`} {...press}>
                  {message.media.map((m) =>
                    m.kind === "gif" ? (
                      <img
                        key={m.url}
                        className="msg__media msg__media--gif"
                        src={m.url}
                        alt="GIF"
                        loading="lazy"
                        decoding="async"
                        width={m.width}
                        height={m.height}
                      />
                    ) : m.kind === "photo" ? (
                      <button
                        key={m.url}
                        type="button"
                        className="msg__media"
                        aria-label={t("chat.openPhoto")}
                        onClick={() => setViewing(m.url)}
                      >
                        <RetryImage src={m.url} alt={t("chat.photo")} loading="lazy" decoding="async" />
                      </button>
                    ) : (m.kind === "post" || m.kind === "listing") && m.id ? (
                      <SharedCard key={m.url} kind={m.kind} id={m.id} />
                    ) : (
                      <VoiceNote key={m.url} id={m.url} url={m.url} ms={m.ms} peaks={m.peaks} mine={mine} />
                    ),
                  )}
                  {message.body === "[removed]" ? (
                    <p className="msg__bubble msg__bubble--note">{t("chat.removed")}</p>
                  ) : (
                    message.body && (
                      <p className="msg__bubble" dir="auto" title={time.format(new Date(message.createdAt))}>
                        {message.body}
                      </p>
                    )
                  )}
                  {reactions.length > 0 && (
                    <button
                      type="button"
                      className="msg__reactions"
                      aria-label={t("msg.reactions")}
                      onClick={(event) => {
                        const stack = event.currentTarget.parentElement;
                        if (stack) setActing({ id: message.id, at: stack.getBoundingClientRect() });
                      }}
                    >
                      {[...new Set(reactions.map((r) => r.emoji))].join("")}
                      {reactions.length > 1 && <span>{reactions.length}</span>}
                    </button>
                  )}
                </div>
                {acting?.id === message.id && (
                  <MessageActions
                    anchor={acting.at}
                    preview={
                      // The same thing as in the chat: a shared card, the photo, a voice note or the text.
                      <>
                        {message.media.slice(0, 1).map((m) =>
                          (m.kind === "post" || m.kind === "listing") && m.id ? (
                            <SharedCard key={m.url} kind={m.kind} id={m.id} />
                          ) : m.kind === "photo" || m.kind === "gif" ? (
                            <RetryImage key={m.url} className="msg__media" src={m.url} alt="" />
                          ) : (
                            <span key={m.url} className="msg__bubble msg__bubble--voice">
                              {t("voice.note")}
                            </span>
                          ),
                        )}
                        {text && (
                          <p className="msg__bubble" dir="auto">
                            {text}
                          </p>
                        )}
                      </>
                    }
                    mine={mine}
                    text={text}
                    myReaction={mineReaction}
                    onReact={(emoji) => react.mutate({ messageId: message.id, emoji })}
                    onUnsend={() => unsend.mutate(message.id)}
                    onReport={() => setReportingMessage(message.id)}
                    onClose={() => setActing(null)}
                  />
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
      {viewing && <PhotoViewer src={viewing} alt={t("chat.photo")} onClose={() => setViewing(null)} />}
      {reportingMessage && (
        <ReportSheet
          target={{ kind: "message", targetId: reportingMessage, parentId: id }}
          onClose={() => setReportingMessage(null)}
        />
      )}
      {away && (
        <button
          type="button"
          className="jump-newest"
          aria-label={t("chat.newest")}
          onClick={() => end.current?.scrollIntoView({ block: "end", behavior: "smooth" })}
        >
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path
              d="M12 4v15M5.5 12.5 12 19l6.5-6.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      )}
      {seen && <p className="chat__seen">{t("chat.seen")}</p>}
      <div ref={end} />
      {chat.isSuccess && info?.status !== "declined" && (
        <form className="composer" onSubmit={onSubmit}>
          {send.error && (
            <p className="field__error" role="alert">
              {error(Object.values(requestErrors(send.error))[0] ?? "generic")}
            </p>
          )}
          {recorder.denied && <p className="field__hint">{t("chat.micDenied")}</p>}
          {photos.length > 0 && (
            <p className="field__hint">{t("chat.photosReady").replace("{n}", String(photos.length))}</p>
          )}
          {picking && (
            <ExpressionSheet
              onClose={() => setPicking(false)}
              onEmoji={(emoji) => {
                const next = insertAtCursor(box.current, body, emoji);
                setBody(next.value);
                requestAnimationFrame(() => box.current?.setSelectionRange(next.caret, next.caret));
              }}
              onGif={(gif) => send.mutate({ body: "", photos: [], gif: gif.id })}
            />
          )}
          <MessageBar
            box={box}
            value={body}
            onChange={setBody}
            placeholder={t("inbox.write")}
            maxLength={MAX_CHAT_TEXT}
            canSend={!!body.trim() || photos.length > 0}
            sending={send.isPending}
            onCamera={(files) => setPhotos(files.slice(0, MAX_CHAT_PHOTOS))}
            onPhotos={(files) => setPhotos(files.slice(0, MAX_CHAT_PHOTOS))}
            recorder={recorder}
            onExpressions={() => setPicking(true)}
          />
        </form>
      )}
      {info?.status === "declined" && <p className="field__hint chat__closed">{t("chat.closed")}</p>}
    </div>
  );
}
