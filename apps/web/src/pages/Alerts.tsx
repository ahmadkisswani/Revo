import type { Alert } from "@revo/contracts";
import { useEffect, useMemo, useRef } from "react";
import { Link } from "react-router";
import { useAlerts, useMarkAlertsRead } from "../api/alerts";
import { useSession } from "../api/session";
import { Avatar } from "../components/Avatar";
import { Icon, type IconName } from "../components/Icon";
import { LoadMore } from "../components/LoadMore";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { dayGroup, timeAgo } from "../lib/time";

const TEXT: Record<Alert["kind"], MessageKey> = {
  like: "alerts.liked",
  comment: "alerts.commented",
  follow: "alerts.followed",
  reply: "alerts.replied",
  mention: "alerts.mentioned",
  group_invite: "alerts.groupInvite",
  group_request: "alerts.groupRequest",
};
const ICON: Record<Alert["kind"], IconName> = {
  like: "heart",
  comment: "comment",
  follow: "me",
  reply: "comment",
  mention: "at",
  group_invite: "people",
  group_request: "people",
};

/** One row: a single alert, or several likes/follows folded together ("Lina and 3 others…"). */
interface Row {
  key: string;
  kind: Alert["kind"];
  alerts: Alert[];
}
type Section = "new" | "today" | "week" | "earlier";
const SECTIONS: Section[] = ["new", "today", "week", "earlier"];

/** Likes on the same post, and follows, fold into one row inside a section. */
function fold(alerts: Alert[]): Row[] {
  const rows: Row[] = [];
  const byKey = new Map<string, Row>();
  for (const alert of alerts) {
    const key =
      alert.kind === "like" ? `like:${alert.postId}` : alert.kind === "follow" ? "follow" : alert.id;
    const row = byKey.get(key);
    if (row && row.alerts.length < 50) row.alerts.push(alert);
    else {
      const fresh = { key: `${key}:${alert.id}`, kind: alert.kind, alerts: [alert] };
      byKey.set(key, fresh);
      rows.push(fresh);
    }
  }
  return rows;
}

export function Alerts() {
  const { t, language } = useI18n();
  const { data: me } = useSession();
  const alerts = useAlerts();
  const markRead = useMarkAlertsRead();
  const items = useMemo(() => alerts.data?.pages.flatMap((page) => page.items) ?? [], [alerts.data]);
  const marked = useRef(false);

  // The sections are fixed when the page opens, so marking them read doesn't move rows around.
  const sections = useMemo(() => {
    const parts: Record<Section, Alert[]> = { new: [], today: [], week: [], earlier: [] };
    for (const alert of items) parts[alert.read ? dayGroup(alert.createdAt) : "new"].push(alert);
    return SECTIONS.map((section) => ({ section, rows: fold(parts[section]) })).filter((s) => s.rows.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alerts.data?.pages.length, alerts.isSuccess]);

  // Opening the page counts as seeing them. The "New" section still shows which ones were new.
  useEffect(() => {
    if (alerts.isSuccess && !marked.current && items.some((alert) => !alert.read)) {
      marked.current = true;
      markRead.mutate();
    }
  }, [alerts.isSuccess, items, markRead]);

  const who = (row: Row) => {
    const names = [...new Map(row.alerts.map((a) => [a.actor.id, a.actor.name])).values()];
    if (names.length === 1) return <strong dir="auto">{names[0]}</strong>;
    if (names.length === 2)
      return (
        <>
          <strong dir="auto">{names[0]}</strong> {t("alerts.and")} <strong dir="auto">{names[1]}</strong>
        </>
      );
    return (
      <>
        <strong dir="auto">{names[0]}</strong>, <strong dir="auto">{names[1]}</strong>{" "}
        {names.length === 3
          ? t("alerts.otherOne")
          : t("alerts.others").replace("{n}", String(names.length - 2))}
      </>
    );
  };

  const target = (row: Row) => {
    const first = row.alerts[0]!;
    if (first.group) return `/groups/${first.group.id}`;
    if (first.postId) return `/posts/${first.postId}`;
    if (row.alerts.length > 1 && me) return `/people/${me.id}/followers`;
    return `/people/${first.actor.id}`;
  };

  return (
    <>
      <header className="topbar">
        <h1 className="topbar__title">{t("tabs.alerts")}</h1>
      </header>
      <section className="page__body">
        {alerts.isPending && <div className="skeleton conversation" aria-busy="true" />}
        {alerts.isError && <p className="notice">{t("error.generic")}</p>}
        {alerts.isSuccess && items.length === 0 && (
          <div className="empty">
            <Icon name="alerts" size={40} />
            <h2 className="empty__title">{t("alerts.empty")}</h2>
            <p className="empty__text">{t("alerts.text")}</p>
          </div>
        )}
        {sections.map(({ section, rows }) => (
          <section key={section} className="list-section" aria-labelledby={`alerts-${section}`}>
            <h2 id={`alerts-${section}`} className="list-section__title">
              {t(`alerts.section.${section}`)}
            </h2>
            <ul className="conversations">
              {rows.map((row) => {
                const first = row.alerts[0]!;
                const faces = [...new Map(row.alerts.map((a) => [a.actor.id, a.actor])).values()].slice(0, 2);
                return (
                  <li key={row.key}>
                    <Link
                      to={target(row)}
                      className={`conversation alert-row${section === "new" ? " conversation--unread" : ""}`}
                    >
                      <span className={`faces faces--${faces.length}`}>
                        {faces.map((face) => (
                          <Avatar
                            key={face.id}
                            id={face.id}
                            name={face.name}
                            url={face.avatarUrl ?? null}
                            size={faces.length > 1 ? "small" : "medium"}
                          />
                        ))}
                        <span className={`alert-kind alert-kind--${row.kind}`} aria-hidden="true">
                          <Icon name={ICON[row.kind]} size={12} />
                        </span>
                      </span>
                      <span className="conversation__text">
                        <span className="alert-row__text">
                          {who(row)} {t(TEXT[row.kind]).replace("{group}", first.group?.name ?? "")}{" "}
                          <span className="conversation__time">{timeAgo(first.createdAt, language)}</span>
                        </span>
                        {first.snippet && row.alerts.length === 1 && (
                          <span className="conversation__last" dir="auto">
                            “{first.snippet}”
                          </span>
                        )}
                      </span>
                      {section === "new" && <span className="dot" aria-label={t("alerts.new")} />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <LoadMore
          hasMore={!!alerts.hasNextPage}
          loading={alerts.isFetchingNextPage}
          onMore={() => alerts.fetchNextPage()}
        />
      </section>
    </>
  );
}
