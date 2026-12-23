import type { RefObject } from "react";
import { useI18n } from "../i18n";
import { Icon } from "./Icon";

/**
 * The rounded message bar (chats and comments): camera on the left, the text, then the mic,
 * photos and sticker buttons. Once there is something to send, they give way to "Send".
 */
export function MessageBar({
  box,
  value,
  onChange,
  placeholder,
  label,
  maxLength,
  canSend,
  sending,
  onCamera,
  onPhotos,
  recorder,
  onExpressions,
}: {
  box: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** The box's name for screen readers; stays the same while the hint text changes. */
  label?: string;
  maxLength: number;
  canSend: boolean;
  sending: boolean;
  onCamera?: (files: File[]) => void;
  onPhotos?: (files: File[]) => void;
  recorder?: { recording: boolean; start: () => void; stop: () => void };
  onExpressions: () => void;
}) {
  const { t } = useI18n();
  const files = (list: FileList | null) => [...(list ?? [])];
  return (
    <div className={`message-bar${recorder?.recording ? " message-bar--recording" : ""}`}>
      {onCamera && (
        <label className="message-bar__camera" aria-label={t("chat.takePhoto")}>
          <Icon name="camera" size={22} />
          <input
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => onCamera(files(e.target.files))}
          />
        </label>
      )}
      <textarea
        ref={box}
        className="message-bar__input"
        dir="auto"
        rows={1}
        maxLength={maxLength}
        value={value}
        placeholder={recorder?.recording ? t("chat.recording") : placeholder}
        aria-label={label ?? placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
      {canSend ? (
        <button className="message-bar__send" disabled={sending}>
          {t("market.send")}
        </button>
      ) : (
        <span className="message-bar__tools">
          {recorder && (
            <button
              type="button"
              className="message-bar__tool"
              aria-pressed={recorder.recording}
              aria-label={recorder.recording ? t("chat.stop") : t("chat.record")}
              onClick={recorder.recording ? recorder.stop : recorder.start}
              disabled={sending}
            >
              <Icon name={recorder.recording ? "stop" : "mic"} size={24} />
            </button>
          )}
          {onPhotos && !recorder?.recording && (
            <label className="message-bar__tool" aria-label={t("chat.addPhotos")}>
              <Icon name="image" size={24} />
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                hidden
                onChange={(e) => onPhotos(files(e.target.files))}
              />
            </label>
          )}
          {!recorder?.recording && (
            <button
              type="button"
              className="message-bar__tool"
              aria-label={t("xs.open")}
              onClick={onExpressions}
            >
              <Icon name="sticker" size={24} />
            </button>
          )}
        </span>
      )}
    </div>
  );
}
