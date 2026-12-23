import type { ChatSummary } from "@revo/contracts";
import { useState } from "react";
import { Link } from "react-router";
import { useChats } from "../api/chats";
import { useConversations } from "../api/market";
import { Icon } from "../components/Icon";
import { useI18n } from "../i18n";
import { Avatar } from "../components/Avatar";

export function Inbox() {
  const { t, language } = useI18n();
  const conversations = useConversations();
  const [box, setBox] = useState<"inbox" | "requests">("inbox");
  const chats = useChats("inbox");
  const requests = useChats("requests");
  const requestCount = requests.data?.length ?? 0;
  const chatRow = (chat: ChatSummary) => (
    <li key={`chat-${chat.id}`}>
      <Link to={`/chats/${chat.id}`} className={`conversation${chat.unread ? " conversation--unread" : ""}`}>
        <Avatar id={chat.with.id} name={chat.with.name} url={chat.with.avatarUrl} />
        <span className="conversation__text">
          <span className="conversation__top">
            <strong dir="auto">{chat.with.name}</strong>
            <span className="conversation__time">{time.format(new Date(chat.lastAt))}</span>
          </span>
          <span className="conversation__last" dir="auto">
            {chat.preview === "[voice]" ? (
              <>
                <Icon name="mic" size={14} /> {t("chat.voice")}
              </>
            ) : chat.preview === "[photo]" ? (
              <>
                <Icon name="camera" size={14} /> {t("chat.photo")}
              </>
            ) : (
              chat.preview
            )}
          </span>
        </span>
        {chat.unread && <span className="dot" aria-label="•" />}
      </Link>
    </li>
  );
  const time = new Intl.DateTimeFormat(language === "ar" ? "ar-JO-u-nu-latn" : "en", { dateStyle: "medium" });

  return (
    <>
      <header className="topbar">
        <h1 className="topbar__title">{t("inbox.title")}</h1>
      </header>
      <section className="page__body">
        <div className="chips" role="tablist" aria-label={t("inbox.title")}>
          {(["inbox", "requests"] as const).map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={box === item}
              className="chip"
              onClick={() => setBox(item)}
            >
              {item === "inbox"
                ? t("chat.chats")
                : `${t("chat.requests")}${requestCount ? ` (${requestCount})` : ""}`}
            </button>
          ))}
        </div>
        {box === "requests" && (
          <>
            {requests.isSuccess && requestCount === 0 && (
              <p className="field__hint">{t("chat.requestsEmpty")}</p>
            )}
            <ul className="conversations">{requests.data?.map(chatRow)}</ul>
          </>
        )}
        {box === "inbox" && chats.data && chats.data.length > 0 && (
          <ul className="conversations">{chats.data.map(chatRow)}</ul>
        )}
        {conversations.isPending && <div className="skeleton conversation" aria-busy="true" />}
        {box === "inbox" &&
          conversations.isSuccess &&
          conversations.data.length === 0 &&
          !chats.data?.length && (
            <div className="empty">
              <Icon name="inbox" size={40} />
              <h2 className="empty__title">{t("inbox.empty")}</h2>
              <p className="empty__text">{t("inbox.emptyText")}</p>
              <Link to="/market" className="button button--primary">
                {t("market.title")}
              </Link>
            </div>
          )}
        <ul className="conversations" hidden={box !== "inbox"}>
          {conversations.data?.map((conversation) => (
            <li key={conversation.id}>
              <Link
                to={`/inbox/${conversation.id}`}
                className={`conversation${conversation.unread ? " conversation--unread" : ""}`}
              >
                <Avatar id={conversation.with.id} name={conversation.with.name} />
                <span className="conversation__text">
                  <span className="conversation__top">
                    <strong dir="auto">{conversation.with.name}</strong>
                    <span className="conversation__time">
                      {time.format(new Date(conversation.lastMessage.at))}
                    </span>
                  </span>
                  <span className="conversation__listing" dir="auto">
                    {conversation.myRole === "buyer" ? t("inbox.buying") : t("inbox.selling")} ·{" "}
                    {conversation.listingTitle}
                  </span>
                  <span className="conversation__last" dir="auto">
                    {conversation.lastMessage.fromMe && `${t("inbox.you")} `}
                    {conversation.lastMessage.body}
                  </span>
                </span>
                {conversation.unread && <span className="dot" aria-label="•" />}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
