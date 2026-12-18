import type { Alert } from "@revo/contracts";
import { useEffect, useMemo, useRef } from "react";
import { Link } from "react-router";
import { useAlerts, useMarkAlertsRead } from "../api/alerts";
import { Icon, type IconName } from "../components/Icon";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { timeAgo } from "../lib/time";

const TEXT: Record<Alert["kind"], MessageKey> = {
  like: "alerts.liked",
  comment: "alerts.commented",
  follow: "alerts.followed",
  reply: "alerts.replied",
  mention: "alerts.mentioned",
};
const ICON: Record<Alert["kind"], IconName> = {
  like: "heart",
  comment: "comment",
  follow: "me",
  reply: "comment",
  mention: "comment",
};

export function Alerts() {
  const { t, language } = useI18n();
  const alerts = useAlerts();
  const markRead = useMarkAlertsRead();
  const items = useMemo(() => alerts.data?.pages.flatMap((page) => page.items) ?? [], [alerts.data]);
  const marked = useRef(false);

  // Opening the page counts as seeing them. The list still shows which ones were new.
  useEffect(() => {
    if (alerts.isSuccess && !marked.current && items.some((alert) => !alert.read)) {
      marked.current = true;
      markRead.mutate();
    }
  }, [alerts.isSuccess, items, markRead]);

  return (
    <>
      <header className="topbar">
        <h1 className="topbar__title">{t("tabs.alerts")}</h1>
      </header>
      <section className="page__body">
        {alerts.isPending && <div className="skeleton conversation" aria-busy="true" />}
        {alerts.isSuccess && items.length === 0 && (
          <div className="empty">
            <Icon name="alerts" size={40} />
            <h2 className="empty__title">{t("alerts.empty")}</h2>
            <p className="empty__text">{t("alerts.text")}</p>
          </div>
        )}
        <ul className="conversations">
          {items.map((alert) => (
            <li key={alert.id}>
              <Link
                to={alert.postId ? `/posts/${alert.postId}` : `/people/${alert.actor.id}`}
                className={`conversation${alert.read ? "" : " conversation--unread"}`}
              >
                <span className="avatar" aria-hidden="true">
                  {alert.actor.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="conversation__text">
                  <span>
                    <strong dir="auto">{alert.actor.name}</strong> {t(TEXT[alert.kind])}
                  </span>
                  {alert.snippet && (
                    <span className="conversation__last" dir="auto">
                      “{alert.snippet}”
                    </span>
                  )}
                  <span className="conversation__time">{timeAgo(alert.createdAt, language)}</span>
                </span>
                <span className={`alert-kind alert-kind--${alert.kind}`} aria-hidden="true">
                  <Icon name={ICON[alert.kind]} size={18} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {alerts.hasNextPage && (
          <button type="button" className="button button--block" onClick={() => alerts.fetchNextPage()}>
            {t("market.more")}
          </button>
        )}
      </section>
    </>
  );
}
