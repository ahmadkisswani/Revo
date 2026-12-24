import type { ChatSummary, Conversation } from "@revo/contracts";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { useChats } from "../api/chats";
import { useConversations } from "../api/market";
import { Avatar } from "../components/Avatar";
import { Icon } from "../components/Icon";
import { NotesRow } from "../components/NotesRow";
import { useI18n } from "../i18n";
import { listTime } from "../lib/time";

/** One row in the list: a private chat or a chat about a market listing. */
type Item =
  | { type: "chat"; at: string; name: string; chat: ChatSummary }
  | { type: "market"; at: string; name: string; conversation: Conversation };

/** Inbox: chats and market chats in one list, newest first; requests wait in their own place. */
export function Inbox() {
  const { t, language } = useI18n();
  const conversations = useConversations();
  const chats = useChats("inbox");
  const requests = useChats("requests");
  const [showRequests, setShowRequests] = useState(false);
  const [query, setQuery] = useState("");
  const requestList = requests.data ?? [];

  const items = useMemo<Item[]>(() => {
    const all: Item[] = [
      ...(chats.data ?? []).map((chat) => ({
        type: "chat" as const,
        at: chat.lastAt,
        // Search finds the name and the last message.
        name: `${chat.with.name} ${chat.preview.startsWith("[") ? "" : chat.preview}`,
        chat,
      })),
      ...(conversations.data ?? []).map((conversation) => ({
        type: "market" as const,
        at: conversation.lastMessage.at,
        name: `${conversation.with.name || t("chat.deletedAccount")} ${conversation.listingTitle}`,
        conversation,
      })),
    ];
    return all.sort((a, b) => b.at.localeCompare(a.at));
  }, [chats.data, conversations.data, t]);

  const q = query.trim().toLowerCase();
  const shown = q ? items.filter((item) => item.name.toLowerCase().includes(q)) : items;
  const unread = items.filter((item) =>
    item.type === "chat" ? item.chat.unread : item.conversation.unread,
  ).length;
  const loading = conversations.isPending || chats.isPending;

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
      chat.preview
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
          <span className="conversation__last" dir="auto">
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
          <span className="conversation__listing" dir="auto">
            <span className="market-tag">
              <Icon name="market" size={12} />
              {c.myRole === "buyer" ? t("inbox.buying") : t("inbox.selling")}
            </span>{" "}
            {c.listingTitle}
          </span>
          <span className="conversation__last" dir="auto">
            {c.lastMessage.fromMe && `${t("inbox.you")} `}
            {c.lastMessage.body}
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
      <section className="page__body">
        <NotesRow />
        {requestList.length > 0 && (
          <button type="button" className="requests-row" onClick={() => setShowRequests(true)}>
            <span className={`faces faces--${Math.min(requestList.length, 2)}`}>
              {requestList.slice(0, 2).map((r) => (
                <Avatar key={r.id} id={r.with.id} name={r.with.name} url={r.with.avatarUrl} size="small" />
              ))}
            </span>
            <span className="conversation__text">
              <strong>{t("chat.requests")}</strong>
              <span className="conversation__last">
                {t(requestList.length === 1 ? "inbox.requestsOne" : "inbox.requestsMany").replace(
                  "{n}",
                  String(requestList.length),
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
