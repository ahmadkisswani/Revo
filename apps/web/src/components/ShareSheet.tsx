import { MAX_SHARE_PEOPLE } from "@revo/contracts";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useChats, useShare } from "../api/chats";
import { useFollows } from "../api/people";
import { useSearch } from "../api/search";
import { useSession } from "../api/session";
import { useDebounced } from "../hooks/useDebounced";
import { useI18n } from "../i18n";
import { Avatar } from "./Avatar";
import { Icon } from "./Icon";

type Person = { id: string; name: string; avatarUrl?: string | null };

/**
 * Share a post or Market listing (ADR 0040). People you talk to come first, then people you
 * follow; search finds anyone. Pick up to 10, add a note (or tap a ready one), Send. Below:
 * copy the link, WhatsApp, or the phone's own share menu.
 */
export function ShareSheet({
  kind,
  id,
  title,
  onClose,
}: {
  kind: "post" | "listing";
  id: string;
  title: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const { data: me } = useSession();
  const chats = useChats("inbox");
  const following = useFollows(me?.id ?? "", "following");
  const [query, setQuery] = useState("");
  const q = useDebounced(query.trim(), 250);
  const search = useSearch(q, "people");
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const share = useShare();
  const link = `${location.origin}${kind === "post" ? `/posts/${id}` : `/market/${id}`}`;

  useEffect(() => {
    const escape = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);

  const people = useMemo(() => {
    const seen = new Set<string>([me?.id ?? ""]);
    const out: Person[] = [];
    const add = (p: Person) => !seen.has(p.id) && (seen.add(p.id), out.push(p));
    if (q.length >= 2) {
      for (const page of search.data?.pages ?? [])
        for (const p of page.people) add({ id: p.id, name: p.displayName, avatarUrl: p.avatarUrl });
      return out;
    }
    for (const c of chats.data ?? []) add({ id: c.with.id, name: c.with.name, avatarUrl: c.with.avatarUrl });
    for (const page of following.data?.pages ?? [])
      for (const p of page.items) add({ id: p.id, name: p.displayName });
    return out.slice(0, 24);
  }, [q, search.data, chats.data, following.data, me?.id]);

  const sent = new Set(share.data?.sent ?? []);
  const failed = new Set(share.data?.failed ?? []);
  const toggle = (person: string) =>
    setPicked((now) =>
      now.includes(person)
        ? now.filter((p) => p !== person)
        : now.length < MAX_SHARE_PEOPLE
          ? [...now, person]
          : now,
    );
  const quick =
    kind === "listing" ? ["share.askPrice", "share.askThink"] : ["share.askThink", "share.askLook"];

  const send = () =>
    share.mutate(
      { kind, id, to: picked, note: note.trim() || undefined },
      { onSuccess: (result) => result.failed.length === 0 && setTimeout(onClose, 900) },
    );

  return createPortal(
    <div className="share" role="dialog" aria-modal="true" aria-labelledby="share-title">
      <button type="button" className="share__backdrop" aria-label={t("app.close")} onClick={onClose} />
      <div className="share__panel">
        <span className="share__grip" aria-hidden="true" />
        <h2 id="share-title" className="share__title">
          {t("share.title")}
        </h2>
        <p className="share__what" dir="auto">
          {title}
        </p>
        <label className="search-bar__field share__search">
          <Icon name="search" size={18} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("share.search")}
            aria-label={t("share.search")}
          />
        </label>

        <ul className="share__people">
          {people.map((p) => {
            const on = picked.includes(p.id);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className="share__person"
                  aria-pressed={on}
                  disabled={sent.has(p.id)}
                  onClick={() => toggle(p.id)}
                >
                  <span className="share__face">
                    <Avatar id={p.id} name={p.name} url={p.avatarUrl ?? undefined} />
                    {(on || sent.has(p.id)) && (
                      <span className={`share__tick${sent.has(p.id) ? " is-sent" : ""}`} aria-hidden="true">
                        ✓
                      </span>
                    )}
                  </span>
                  <span className="share__name" dir="auto">
                    {sent.has(p.id) ? t("share.sent") : failed.has(p.id) ? t("share.failed") : p.name}
                  </span>
                </button>
              </li>
            );
          })}
          {people.length === 0 && <li className="field__hint share__empty">{t("share.nobody")}</li>}
        </ul>

        {picked.length > 0 && (
          <div className="share__send">
            <div className="chips">
              {quick.map((key) => (
                <button key={key} type="button" className="chip" onClick={() => setNote(t(key as never))}>
                  {t(key as never)}
                </button>
              ))}
            </div>
            <input
              className="field__input"
              dir="auto"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("share.note")}
              aria-label={t("share.note")}
            />
            <button
              type="button"
              className="button button--signal button--block"
              disabled={share.isPending}
              onClick={send}
            >
              {picked.length === 1
                ? t("share.sendOne")
                : t("share.sendMany").replace("{n}", String(picked.length))}
            </button>
            {share.isError && (
              <p className="field__error" role="alert">
                {t("error.generic")}
              </p>
            )}
          </div>
        )}

        <div className="share__out">
          <button
            type="button"
            className="share__out-item"
            onClick={() =>
              navigator.clipboard
                ?.writeText(link)
                .then(() => setCopied(true))
                .catch(() => undefined)
            }
          >
            <span className="share__out-icon">
              <Icon name="at" size={22} />
            </span>
            {copied ? t("share.copied") : t("share.copy")}
          </button>
          <a
            className="share__out-item"
            href={`https://wa.me/?text=${encodeURIComponent(`${title} ${link}`)}`}
            target="_blank"
            rel="noreferrer"
          >
            <span className="share__out-icon">
              <Icon name="chat" size={22} />
            </span>
            WhatsApp
          </a>
          {"share" in navigator && (
            <button
              type="button"
              className="share__out-item"
              onClick={() => navigator.share({ title, url: link }).catch(() => undefined)}
            >
              <span className="share__out-icon">
                <Icon name="send" size={22} />
              </span>
              {t("share.more")}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
