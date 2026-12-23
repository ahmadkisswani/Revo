import { useEffect, useRef } from "react";
import { useI18n } from "../i18n";

/** A small built-in set (no library): faces, hands, cars and the road, and a few signs. */
const GROUPS: { key: "faces" | "hands" | "cars" | "signs"; emoji: string[] }[] = [
  {
    key: "faces",
    emoji: [
      "😀",
      "😂",
      "🤣",
      "😍",
      "😎",
      "🤩",
      "😉",
      "😅",
      "🙂",
      "🤔",
      "😮",
      "😳",
      "😢",
      "😭",
      "😡",
      "🥲",
      "😴",
      "🤯",
      "🥳",
      "😬",
    ],
  },
  {
    key: "hands",
    emoji: ["👍", "👎", "👏", "🙌", "🙏", "💪", "🤝", "👌", "✌️", "🤞", "👊", "🤙", "👋", "☝️", "🫡", "🤘"],
  },
  {
    key: "cars",
    emoji: [
      "🚗",
      "🏎️",
      "🚙",
      "🚕",
      "🛻",
      "🚐",
      "🏍️",
      "🛞",
      "⛽",
      "🔧",
      "🔩",
      "🛠️",
      "🏁",
      "🚦",
      "🛣️",
      "🅿️",
      "💨",
      "🔥",
      "⚡",
      "🔋",
    ],
  },
  {
    key: "signs",
    emoji: ["❤️", "🧡", "💯", "✅", "❌", "⭐", "✨", "🎉", "💰", "📍", "📸", "🎵", "👀", "💥", "⚠️", "🆒"],
  },
];

/** A panel of emoji above the message box; picking one puts it where the cursor is. */
export function EmojiPicker({ onPick, onClose }: { onPick: (emoji: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (event: PointerEvent) => {
      if (panel.current && !panel.current.contains(event.target as Node)) onClose();
    };
    const escape = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [onClose]);
  return (
    <div ref={panel} className="emoji-panel" role="dialog" aria-label={t("emoji.title")}>
      {GROUPS.map((group) => (
        <section key={group.key} aria-label={t(`emoji.${group.key}`)}>
          <h3 className="emoji-panel__title">{t(`emoji.${group.key}`)}</h3>
          <div className="emoji-panel__grid">
            {group.emoji.map((emoji) => (
              <button
                key={emoji}
                type="button"
                className="emoji-panel__item"
                onClick={() => onPick(emoji)}
                aria-label={emoji}
              >
                {emoji}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/** Puts text at the cursor of a text box and returns the new value and cursor place. */
export function insertAtCursor(
  box: HTMLTextAreaElement | null,
  value: string,
  text: string,
): { value: string; caret: number } {
  const start = box?.selectionStart ?? value.length;
  const end = box?.selectionEnd ?? value.length;
  return { value: value.slice(0, start) + text + value.slice(end), caret: start + text.length };
}
