import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import { placeholderPeaks } from "../lib/peaks";

const SPEEDS = [1, 1.5, 2] as const;
/** Only one voice note plays at a time, like in other chat apps. */
let playing: HTMLAudioElement | null = null;

const clock = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * A voice note (ADR 0037): play and pause, a waveform that fills as it plays (tap it to jump),
 * its real length, and 1× / 1.5× / 2× speed.
 */
export function VoiceNote({
  url,
  ms,
  peaks,
  id,
  mine,
}: {
  url: string;
  ms?: number;
  peaks?: number[];
  id: string;
  mine: boolean;
}) {
  const { t } = useI18n();
  const audio = useRef<HTMLAudioElement>(null);
  const [on, setOn] = useState(false);
  const [at, setAt] = useState(0);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  // The stored length: the recording itself often doesn't say (webm), which showed "00:00".
  const length = (ms ?? 0) / 1000;
  const bars = peaks?.length ? peaks : placeholderPeaks(id);

  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    const tick = () => setAt(el.currentTime);
    const end = () => (setOn(false), setAt(0));
    const pause = () => setOn(false);
    el.addEventListener("timeupdate", tick);
    el.addEventListener("ended", end);
    el.addEventListener("pause", pause);
    return () => {
      el.removeEventListener("timeupdate", tick);
      el.removeEventListener("ended", end);
      el.removeEventListener("pause", pause);
      if (playing === el) playing = null;
    };
  }, []);

  const toggle = async () => {
    const el = audio.current;
    if (!el) return;
    if (on) return el.pause();
    if (playing && playing !== el) playing.pause();
    playing = el;
    el.playbackRate = speed;
    try {
      await el.play();
      setOn(true);
    } catch {
      setOn(false);
    }
  };
  const seek = (fraction: number) => {
    const el = audio.current;
    if (!el || !length) return;
    el.currentTime = fraction * length;
    setAt(el.currentTime);
  };
  const nextSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
    setSpeed(next);
    if (audio.current) audio.current.playbackRate = next;
  };
  const done = length ? Math.min(1, at / length) : 0;

  return (
    <div className={`voice${mine ? " voice--mine" : ""}`}>
      <audio ref={audio} src={url} preload="none" />
      <button
        type="button"
        className="voice__play"
        onClick={toggle}
        aria-label={on ? t("voice.pause") : t("voice.play")}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          {on ? (
            <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" />
          ) : (
            <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />
          )}
        </svg>
      </button>
      <div
        className="voice__wave"
        role="slider"
        tabIndex={0}
        aria-label={t("voice.position")}
        aria-valuemin={0}
        aria-valuemax={Math.round(length)}
        aria-valuenow={Math.round(at)}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const x = (event.clientX - box.left) / box.width;
          seek(x);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            event.preventDefault();
            seek(Math.min(1, Math.max(0, done + (event.key === "ArrowRight" ? 0.1 : -0.1))));
          }
        }}
      >
        {bars.map((h, i) => (
          <span
            key={i}
            className={i / bars.length < done ? "is-played" : undefined}
            style={{ height: `${Math.max(3, (h / 31) * 28)}px` }}
          />
        ))}
      </div>
      <span className="voice__time">{clock(on || at ? at : length)}</span>
      {(on || at > 0) && (
        <button type="button" className="voice__speed" onClick={nextSpeed} aria-label={t("voice.speed")}>
          {speed}×
        </button>
      )}
    </div>
  );
}
