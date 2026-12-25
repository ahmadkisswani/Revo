import type { ChatSummary, Conversation, InboxItem } from "@revo/contracts";
import { useState } from "react";
import { Link } from "react-router";
import { useChats } from "../api/chats";
import { useInbox } from "../api/inbox";
import { Avatar } from "../components/Avatar";
import { Icon } from "../components/Icon";
import { NotesRow } from "../components/NotesRow";
import { useI18n } from "../i18n";
import { listTime } from "../lib/time";
import "../styles/bidi.css";

/**
 * Inbox: the server sends chats and market chats as one list, newest first, with the unread
 * count and the waiting requests (ADR 0054). The page draws it; the search box only filters the
 * rows already on screen by what the person typed.
 *
 * Each row's lines follow the page's direction; what people wrote (message, listing title) is its
 * own island, so "You:" stays in front of a message in the other script (ADR 0071).
 */
export function Inbox() {
  const { t, language } = useI18n();
  const inbox = useInbox();
  const [showRequests, setShowRequests] = useState(false);
  const requests = useChats("requests", showRequests);
  const [query, setQuery] = useState("");
  const items = inbox.data?.items ?? [];
  const waiting = inbox.data?.requests ?? { count: 0, preview: [] };
  const requestList = requests.data ?? [];

  // What the search box looks in: the name, and the last message or the listing's title.
  const searchText = (item: InboxItem) =>
    item.type === "chat"
      ? `${item.chat.with.name} ${item.chat.preview.startsWith("[") ? "" : item.chat.preview}`
      : `${item.conversation.with.name || t("chat.deletedAccount")} ${item.conversation.listingTitle}`;
  const q = query.trim().toLowerCase();
  const shown = q ? items.filter((item) => searchText(item).toLowerCase().includes(q)) : items;
  const unread = inbox.data?.unreadCount ?? 0;
  const loading = inbox.isPending;

  const preview = (chat: ChatSummary) =>
    chat.preview === "[voice]" ? (
      <>
        <Icon name="mic" size={14} /> {t("chat.voice")}
      </>
    ) : chat.preview === "[photo]" ? (
      <>
        <Icon name="camera" size={14} /> {t("chat.photo")}
      </>
    ) : chat.preview === "[post]" || chat.preview === "[listing]" ? (
      <>
        <Icon name="send" size={14} /> {t(chat.preview === "[post]" ? "share.aPost" : "share.aListing")}
      </>
    ) : chat.preview === "[gif]" ? (
      <>
        <Icon name="gif" size={14} /> GIF
      </>
    ) : chat.preview === "[removed]" ? (
      t("chat.removed")
    ) : (
      <bdi>{chat.preview}</bdi>
    );

  const chatRow = (chat: ChatSummary) => (
    <li key={`chat-${chat.id}`}>
      <Link to={`/chats/${chat.id}`} className={`conversation${chat.unread ? " conversation--unread" : ""}`}>
        <Avatar id={chat.with.id} name={chat.with.name} url={chat.with.avatarUrl} />
        <span className="conversation__text">
          <span className="conversation__top">
            <strong dir="auto">{chat.with.name}</strong>
            <span className="conversation__time">{listTime(chat.lastAt, language)}</span>
          </span>
          <span className="conversation__last bidi-line">
            {chat.lastFromMe && `${t("inbox.you")} `}
            {preview(chat)}
          </span>
        </span>
        {chat.unread && <span className="dot" aria-label={t("inbox.unread")} />}
      </Link>
    </li>
  );

  const marketRow = (c: Conversation) => (
    <li key={`market-${c.id}`}>
      <Link to={`/inbox/${c.id}`} className={`conversation${c.unread ? " conversation--unread" : ""}`}>
        <Avatar id={c.with.id} name={c.with.name} url={c.with.avatarUrl ?? null} />
        <span className="conversation__text">
          <span className="conversation__top">
            <strong dir="auto">{c.with.name || t("chat.deletedAccount")}</strong>
            <span className="conversation__time">{listTime(c.lastMessage.at, language)}</span>
          </span>
          <span className="conversation__listing bidi-line">
            <span className="market-tag">
              <Icon name="market" size={12} />
              {c.myRole === "buyer" ? t("inbox.buying") : t("inbox.selling")}
            </span>{" "}
            <bdi>{c.listingTitle}</bdi>
          </span>
          <span className="conversation__last bidi-line">
            {c.lastMessage.fromMe && `${t("inbox.you")} `}
            <bdi>{c.lastMessage.body}</bdi>
          </span>
        </span>
        {c.unread && <span className="dot" aria-label={t("inbox.unread")} />}
      </Link>
    </li>
  );

  if (showRequests)
    return (
      <>
        <header className="topbar">
          <button type="button" className="topbar__back" onClick={() => setShowRequests(false)}>
            {t("app.back")}
          </button>
          <h1 className="topbar__title">{t("chat.requests")}</h1>
          <span aria-hidden="true" />
        </header>
        <section className="page__body">
          <p className="field__hint">{t("inbox.requestsHint")}</p>
          {requests.isSuccess && requestList.length === 0 && (
            <p className="field__hint">{t("chat.requestsEmpty")}</p>
          )}
          <ul className="conversations">{requestList.map(chatRow)}</ul>
        </section>
      </>
    );

  return (
    <>
      <header className="topbar">
        <h1 className="topbar__title">
          {t("inbox.title")}
          {unread > 0 && <span className="topbar__count">{unread}</span>}
        </h1>
      </header>
      <section className="page__body inbox">
        <NotesRow />
        {waiting.count > 0 && (
          <button type="button" className="requests-row" onClick={() => setShowRequests(true)}>
            <span className={`faces faces--${waiting.preview.length}`}>
              {waiting.preview.map((r) => (
                <Avatar key={r.id} id={r.with.id} name={r.with.name} url={r.with.avatarUrl} size="small" />
              ))}
            </span>
            <span className="conversation__text">
              <strong>{t("chat.requests")}</strong>
              <span className="conversation__last">
                {t(waiting.count === 1 ? "inbox.requestsOne" : "inbox.requestsMany").replace(
                  "{n}",
                  String(waiting.count),
                )}
              </span>
            </span>
            <span className="row-link__chevron" aria-hidden="true">
              ›
            </span>
          </button>
        )}

        {items.length > 0 && (
          <label className="group-search inbox-search">
            <Icon name="search" size={20} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("inbox.search")}
              aria-label={t("inbox.search")}
            />
          </label>
        )}

        {loading && items.length === 0 && <div className="skeleton conversation" aria-busy="true" />}
        {!loading && items.length === 0 && (
          <div className="empty">
            <Icon name="inbox" size={40} />
            <h2 className="empty__title">{t("inbox.empty")}</h2>
            <p className="empty__text">{t("inbox.emptyText")}</p>
          </div>
        )}
        {q && shown.length === 0 && <p className="field__hint">{t("inbox.noMatch")}</p>}
        <ul className="conversations">
          {shown.map((item) => (item.type === "chat" ? chatRow(item.chat) : marketRow(item.conversation)))}
        </ul>
      </section>
    </>
  );
}
