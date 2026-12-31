import { MAX_SHARE_GROUPS, MAX_SHARE_PEOPLE } from "@revo/contracts";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useShare, useShareTargets } from "../api/chats";
import { usePublicOrigin } from "../api/config";
import { useDebounced } from "../hooks/useDebounced";
import { useI18n } from "../i18n";
import { Avatar } from "./Avatar";
import { Icon } from "./Icon";

/**
 * Share a post or Market listing (ADR 0040, 0051) with people and into your groups. The server
 * gives the list: people who drive the same car as you first (with a car mark), then people you
 * talk to and follow, and the groups you may post in; search filters both. Pick up to 10 people
 * and 5 groups, add a note (or tap a ready one), Send. Below: copy the link, WhatsApp, or the
 * phone's own share menu.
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
  const [query, setQuery] = useState("");
  const q = useDebounced(query.trim(), 250);
  const targets = useShareTargets(q.length >= 2 ? q : "", kind, id);
  const [picked, setPicked] = useState<string[]>([]);
  const [pickedGroups, setPickedGroups] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);
  const share = useShare();
  const origin = usePublicOrigin();
  const link = `${origin}${kind === "post" ? `/posts/${id}` : `/market/${id}`}`;

  useEffect(() => {
    const escape = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);

  const people = targets.data?.people ?? [];
  const groups = targets.data?.groups ?? [];
  const onlyGroup = targets.data?.onlyGroup ?? null;

  const sent = new Set(share.data?.sent ?? []);
  const failed = new Set(share.data?.failed ?? []);
  const posted = new Set(share.data?.groups?.sent ?? []);
  const refused = new Set(share.data?.groups?.failed ?? []);
  const toggleIn = (set: typeof setPicked, max: number) => (item: string) =>
    set((now) =>
      now.includes(item) ? now.filter((p) => p !== item) : now.length < max ? [...now, item] : now,
    );
  const toggle = toggleIn(setPicked, MAX_SHARE_PEOPLE);
  const toggleGroup = toggleIn(setPickedGroups, MAX_SHARE_GROUPS);
  const count = picked.length + pickedGroups.length;
  const quick =
    kind === "listing" ? ["share.askPrice", "share.askThink"] : ["share.askThink", "share.askLook"];

  const send = () =>
    share.mutate(
      {
        kind,
        id,
        ...(picked.length ? { to: picked } : {}),
        ...(pickedGroups.length ? { groups: pickedGroups } : {}),
        note: note.trim() || undefined,
      },
      {
        onSuccess: (result) =>
          result.failed.length === 0 && !result.groups?.failed.length && setTimeout(onClose, 900),
      },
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
            placeholder={t("share.searchAll")}
            aria-label={t("share.searchAll")}
          />
        </label>

        {onlyGroup ? (
          <p className="field__hint share__only">{t("share.onlyGroup")}</p>
        ) : (
          <ul className="share__people">
            {people.map((p) => {
              const on = picked.includes(p.id);
              const car = p.sameCar ? t("share.sameCar").replace("{car}", p.sameCar) : null;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className="share__person"
                    aria-pressed={on}
                    aria-label={car ? `${p.name} · ${car}` : undefined}
                    disabled={sent.has(p.id)}
                    onClick={() => toggle(p.id)}
                  >
                    <span className="share__face">
                      <Avatar id={p.id} name={p.name} url={p.avatarUrl ?? undefined} />
                      {car && (
                        <span className="share__car" title={car} aria-hidden="true">
                          <Icon name="car" size={13} />
                        </span>
                      )}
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
            {people.length === 0 && !targets.isPending && (
              <li className="field__hint share__empty">{t("share.nobody")}</li>
            )}
          </ul>
        )}

        {groups.length > 0 && (
          <section className="share__groups" aria-labelledby="share-groups">
            <h3 id="share-groups" className="share__heading">
              {t("share.groups")}
            </h3>
            <ul className="share__people">
              {groups.map((g) => {
                const on = pickedGroups.includes(g.id);
                return (
                  <li key={g.id}>
                    <button
                      type="button"
                      className="share__person"
                      aria-pressed={on}
                      disabled={posted.has(g.id)}
                      onClick={() => toggleGroup(g.id)}
                    >
                      <span className="share__face share__face--group">
                        {g.photoUrl ? (
                          <img src={`${g.photoUrl}?w=160`} alt="" loading="lazy" />
                        ) : (
                          <Icon name="people" size={24} />
                        )}
                        {(on || posted.has(g.id)) && (
                          <span
                            className={`share__tick${posted.has(g.id) ? " is-sent" : ""}`}
                            aria-hidden="true"
                          >
                            ✓
                          </span>
                        )}
                      </span>
                      <span className="share__name" dir="auto">
                        {posted.has(g.id)
                          ? t("share.posted")
                          : refused.has(g.id)
                            ? t("share.failed")
                            : g.name}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {count > 0 && (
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
              {count === 1
                ? t("share.sendOne")
                : pickedGroups.length === 0
                  ? t("share.sendMany").replace("{n}", String(count))
                  : t("share.sendAll").replace("{n}", String(count))}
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
