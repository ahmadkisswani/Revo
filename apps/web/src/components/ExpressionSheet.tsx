import type { Gif } from "@revo/contracts";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useGifs } from "../api/gifs";
import { useDebounced } from "../hooks/useDebounced";
import { useI18n } from "../i18n";
import { findEmoji } from "../lib/emoji";
import { Icon, type IconName } from "./Icon";
import { LoadMore } from "./LoadMore";

type Tab = "emoji" | "stickers" | "gifs";
const TABS: { tab: Tab; icon: IconName }[] = [
  { tab: "emoji", icon: "smile" },
  { tab: "stickers", icon: "sticker" },
  { tab: "gifs", icon: "gif" },
];

// Recently used, kept on this phone only. Storage can be missing (private mode): then there are none.
const RECENT_EMOJI = "revo.recent.emoji";
const RECENT_GIFS = "revo.recent.gifs";
function readRecent<T>(key: string): T[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]") as T[];
  } catch {
    return [];
  }
}
function remember<T>(key: string, item: T, same: (a: T) => boolean, max: number) {
  try {
    localStorage.setItem(
      key,
      JSON.stringify([item, ...readRecent<T>(key).filter((x) => !same(x))].slice(0, max)),
    );
  } catch {
    // nothing to keep
  }
}

type RecentGif = Gif & { sticker?: boolean };

/**
 * One bottom sheet for emoji, stickers and GIFs (ADR 0034): search at the top, recently used
 * first, and the three kinds as tabs at the bottom.
 */
export function ExpressionSheet({
  onEmoji,
  onGif,
  onClose,
}: {
  onEmoji?: (emoji: string) => void;
  onGif: (gif: Gif) => void;
  onClose: () => void;
}) {
  const { t, language } = useI18n();
  const [tab, setTab] = useState<Tab>(onEmoji ? "emoji" : "stickers");
  const [q, setQ] = useState("");
  const query = useDebounced(q, 350);
  const gifs = useGifs(query, language, tab !== "emoji", tab === "stickers" ? "stickers" : "gifs");
  const pages = gifs.data?.pages ?? [];
  const items = pages.flatMap((page) => page.items);
  const recentEmoji = readRecent<string>(RECENT_EMOJI);
  const recentGifs = readRecent<RecentGif>(RECENT_GIFS).filter((g) => !!g.sticker === (tab === "stickers"));

  useEffect(() => {
    const escape = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);

  const pickEmoji = (emoji: string) => {
    remember(RECENT_EMOJI, emoji, (x) => x === emoji, 16);
    onEmoji?.(emoji);
    onClose();
  };
  const pickGif = (gif: Gif) => {
    remember<RecentGif>(RECENT_GIFS, { ...gif, sticker: tab === "stickers" }, (x) => x.id === gif.id, 24);
    onGif(gif);
    onClose();
  };
  const gifButton = (gif: Gif) => (
    <button
      key={gif.id}
      type="button"
      className={`gif-grid__item${tab === "stickers" ? " gif-grid__item--sticker" : ""}`}
      onClick={() => pickGif(gif)}
      aria-label={gif.title || t(tab === "stickers" ? "xs.stickers" : "gif.title")}
    >
      <img
        src={gif.previewUrl}
        alt=""
        loading="lazy"
        decoding="async"
        width={gif.width}
        height={gif.height}
      />
    </button>
  );
  const emoji = findEmoji(q);
  const off = pages[0]?.enabled === false;

  // Drawn at the top of the page, so it sits above the app's menu bar.
  return createPortal(
    <div className="sheet xsheet" role="dialog" aria-modal="true" aria-label={t(`xs.${tab}`)}>
      <button type="button" className="sheet__backdrop" aria-hidden="true" tabIndex={-1} onClick={onClose} />
      <div className="xsheet__panel">
        <span className="xsheet__handle" aria-hidden="true" />
        <label className="xsheet__search">
          <Icon name="search" size={20} />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t(`xs.search.${tab}`)}
            aria-label={t(`xs.search.${tab}`)}
            maxLength={50}
          />
        </label>

        <div className="xsheet__body">
          {tab === "emoji" ? (
            <>
              {!q && recentEmoji.length > 0 && (
                <section>
                  <h3 className="xsheet__title">{t("xs.recent")}</h3>
                  <div className="emoji-grid">
                    {recentEmoji.map((e) => (
                      <button
                        key={`r${e}`}
                        type="button"
                        className="emoji-grid__item"
                        onClick={() => pickEmoji(e)}
                        aria-label={e}
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                </section>
              )}
              <section>
                {!q && <h3 className="xsheet__title">{t("xs.emoji")}</h3>}
                {emoji.length === 0 && <p className="field__hint">{t("xs.noEmoji")}</p>}
                <div className="emoji-grid">
                  {emoji.map((e) => (
                    <button
                      key={e}
                      type="button"
                      className="emoji-grid__item"
                      onClick={() => pickEmoji(e)}
                      aria-label={e}
                    >
                      {e}
                    </button>
                  ))}
                </div>
              </section>
            </>
          ) : (
            <>
              {off && <p className="field__hint">{t("gif.off")}</p>}
              {gifs.isError && <p className="notice">{t("gif.failed")}</p>}
              {!q && recentGifs.length > 0 && (
                <section>
                  <h3 className="xsheet__title">{t("xs.recent")}</h3>
                  <div className="gif-row">{recentGifs.slice(0, 8).map(gifButton)}</div>
                </section>
              )}
              <section>
                {!q && !off && <h3 className="xsheet__title">GIPHY</h3>}
                {gifs.isSuccess && !off && items.length === 0 && (
                  <p className="field__hint">{t("gif.none")}</p>
                )}
                <div className="gif-grid">
                  {gifs.isPending &&
                    Array.from({ length: 6 }, (_, i) => <span key={i} className="gif-grid__item skeleton" />)}
                  {items.map(gifButton)}
                </div>
                <LoadMore
                  hasMore={!!gifs.hasNextPage}
                  loading={gifs.isFetchingNextPage}
                  onMore={() => gifs.fetchNextPage()}
                />
              </section>
              <p className="gif-sheet__credit">{t("gif.credit")}</p>
            </>
          )}
        </div>

        <nav className="xsheet__tabs" role="tablist" aria-label={t("xs.kinds")}>
          {TABS.filter((x) => x.tab !== "emoji" || onEmoji).map((x) => (
            <button
              key={x.tab}
              type="button"
              role="tab"
              aria-selected={tab === x.tab}
              aria-label={t(`xs.${x.tab}`)}
              className="xsheet__tab"
              onClick={() => (setTab(x.tab), setQ(""))}
            >
              <Icon name={x.icon} size={28} />
            </button>
          ))}
        </nav>
      </div>
    </div>,
    document.body,
  );
}
