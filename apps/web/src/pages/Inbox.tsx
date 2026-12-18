import { Link } from "react-router";
import { useConversations } from "../api/market";
import { Icon } from "../components/Icon";
import { useI18n } from "../i18n";

export function Inbox() {
  const { t, language } = useI18n();
  const conversations = useConversations();
  const time = new Intl.DateTimeFormat(language === "ar" ? "ar-JO-u-nu-latn" : "en", { dateStyle: "medium" });

  return (
    <>
      <header className="topbar">
        <h1 className="topbar__title">{t("inbox.title")}</h1>
      </header>
      <section className="page__body">
        {conversations.isPending && <div className="skeleton conversation" aria-busy="true" />}
        {conversations.isSuccess && conversations.data.length === 0 && (
          <div className="empty">
            <Icon name="inbox" size={40} />
            <h2 className="empty__title">{t("inbox.empty")}</h2>
            <p className="empty__text">{t("inbox.emptyText")}</p>
            <Link to="/market" className="button button--primary">
              {t("market.title")}
            </Link>
          </div>
        )}
        <ul className="conversations">
          {conversations.data?.map((conversation) => (
            <li key={conversation.id}>
              <Link
                to={`/inbox/${conversation.id}`}
                className={`conversation${conversation.unread ? " conversation--unread" : ""}`}
              >
                <span className="avatar" aria-hidden="true">
                  {conversation.with.name.slice(0, 1).toUpperCase()}
                </span>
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
