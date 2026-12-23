import { EmojiPicker, insertAtCursor } from "../components/EmojiPicker";
import { GifPicker } from "../components/GifPicker";
import { MoreMenu } from "../components/MoreMenu";
import { ReportSheet } from "../components/ReportSheet";
import { Icon } from "../components/Icon";
import { MAX_CHAT_PHOTOS, MAX_CHAT_TEXT, MAX_VOICE_MS } from "@revo/contracts";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { useChat, useChatAction, useSendChat } from "../api/chats";
import { useSession } from "../api/session";
import { Avatar } from "../components/Avatar";
import { RetryImage } from "../components/RetryImage";
import { useI18n } from "../i18n";
import { requestErrors } from "./form-errors";

/** Records a voice note with the microphone, up to 2 minutes (it stops by itself). */
function useRecorder(onDone: (blob: Blob, ms: number) => void) {
  const recorder = useRef<MediaRecorder | null>(null);
  const [recording, setRecording] = useState(false);
  const [denied, setDenied] = useState(false);
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const media = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const began = performance.now();
      media.ondataavailable = (event) => chunks.push(event.data);
      media.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        const ms = Math.min(performance.now() - began, MAX_VOICE_MS);
        if (ms > 500) onDone(new Blob(chunks, { type: media.mimeType }), ms);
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

/** A private chat (ADR 0029): text, up to 4 photos, voice notes; "Seen"; accept or decline a request. */
export function ChatPage() {
  const { id = "" } = useParams();
  const { t, error, language } = useI18n();
  const { data: me } = useSession();
  const chat = useChat(id);
  const [reporting, setReporting] = useState(false);
  const [picking, setPicking] = useState<"emoji" | "gif" | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const action = useChatAction(id);
  const send = useSendChat(id);
  const [body, setBody] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const end = useRef<HTMLDivElement>(null);
  const recorder = useRecorder((blob, ms) => send.mutate({ body: "", photos: [], voice: { blob, ms } }));
  const time = new Intl.DateTimeFormat(language === "ar" ? "ar-JO-u-nu-latn" : "en", { timeStyle: "short" });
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
        {items.map((message) => (
          <li key={message.id} className={`bubble${message.senderId === me?.id ? " bubble--mine" : ""}`}>
            {message.media.map((m) =>
              m.kind === "gif" ? (
                <img
                  key={m.url}
                  className="gif-inline"
                  src={m.url}
                  alt="GIF"
                  loading="lazy"
                  decoding="async"
                  width={m.width}
                  height={m.height}
                />
              ) : m.kind === "photo" ? (
                <a key={m.url} href={m.url} target="_blank" rel="noreferrer" className="chat__photo">
                  <RetryImage src={m.url} alt={t("chat.photo")} loading="lazy" decoding="async" />
                </a>
              ) : (
                <audio
                  key={m.url}
                  className="chat__voice"
                  controls
                  preload="none"
                  src={m.url}
                  aria-label={t("chat.voice")}
                />
              ),
            )}
            {message.body === "[removed]" ? (
              <em className="muted">{t("chat.removed")}</em>
            ) : (
              message.body && <span dir="auto">{message.body}</span>
            )}
            <time dateTime={message.createdAt}>{time.format(new Date(message.createdAt))}</time>
          </li>
        ))}
      </ol>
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
                send.mutate({ body: "", photos: [], gif: gif.id });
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
            <label className="icon-button chat__attach" aria-label={t("chat.addPhotos")}>
              <Icon name="camera" size={22} />
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                hidden
                onChange={(event) => setPhotos([...(event.target.files ?? [])].slice(0, MAX_CHAT_PHOTOS))}
              />
            </label>
            <textarea
              ref={box}
              className="field__input composer__input"
              dir="auto"
              rows={1}
              maxLength={MAX_CHAT_TEXT}
              value={body}
              placeholder={t("inbox.write")}
              aria-label={t("inbox.write")}
              onChange={(event) => setBody(event.target.value)}
            />
            {body.trim() || photos.length ? (
              <button
                className="button button--primary chat__send"
                disabled={send.isPending}
                aria-label={t("market.send")}
              >
                <Icon name="send" size={20} />
              </button>
            ) : (
              <button
                type="button"
                className={`button button--small${recorder.recording ? " button--danger" : ""}`}
                aria-pressed={recorder.recording}
                onClick={recorder.recording ? recorder.stop : recorder.start}
                disabled={send.isPending}
              >
                <Icon name={recorder.recording ? "stop" : "mic"} size={20} />
                {recorder.recording ? t("chat.stop") : t("chat.record")}
              </button>
            )}
          </div>
        </form>
      )}
      {info?.status === "declined" && <p className="field__hint chat__closed">{t("chat.closed")}</p>}
    </div>
  );
}
