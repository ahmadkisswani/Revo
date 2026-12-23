import type { Gif } from "@revo/contracts";
import { useState } from "react";
import { useGifs } from "../api/gifs";
import { useDebounced } from "../hooks/useDebounced";
import { useI18n } from "../i18n";
import { Icon } from "./Icon";
import { LoadMore } from "./LoadMore";

/** Search GIPHY (through Revo) and pick a GIF (ADR 0034). */
export function GifPicker({ onPick, onClose }: { onPick: (gif: Gif) => void; onClose: () => void }) {
  const { t, language } = useI18n();
  const [q, setQ] = useState("");
  const query = useDebounced(q, 350);
  const gifs = useGifs(query, language, true);
  const pages = gifs.data?.pages ?? [];
  const items = pages.flatMap((page) => page.items);
  const off = pages[0]?.enabled === false;

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="gif-title">
      <button type="button" className="sheet__backdrop" aria-hidden="true" tabIndex={-1} onClick={onClose} />
      <div className="sheet__panel gif-sheet">
        <h2 id="gif-title" className="visually-hidden">
          {t("gif.title")}
        </h2>
        <label className="group-search">
          <Icon name="search" size={20} />
          <input
            type="search"
            value={q}
            autoFocus
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("gif.search")}
            aria-label={t("gif.search")}
            maxLength={50}
          />
        </label>
        {off && <p className="field__hint">{t("gif.off")}</p>}
        {gifs.isError && <p className="notice">{t("gif.failed")}</p>}
        {gifs.isSuccess && !off && items.length === 0 && <p className="field__hint">{t("gif.none")}</p>}
        <div className="gif-grid">
          {gifs.isPending &&
            Array.from({ length: 6 }, (_, i) => <span key={i} className="gif-grid__item skeleton" />)}
          {items.map((gif) => (
            <button
              key={gif.id}
              type="button"
              className="gif-grid__item"
              onClick={() => onPick(gif)}
              aria-label={gif.title || t("gif.title")}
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
          ))}
        </div>
        <LoadMore
          hasMore={!!gifs.hasNextPage}
          loading={gifs.isFetchingNextPage}
          onMore={() => gifs.fetchNextPage()}
        />
        <p className="gif-sheet__credit">{t("gif.credit")}</p>
      </div>
    </div>
  );
}
