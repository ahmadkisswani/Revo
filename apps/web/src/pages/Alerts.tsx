import type { AlertGroup, AlertKind, AlertSection } from "@revo/contracts";
import { useEffect, useMemo, useRef } from "react";
import { Link } from "react-router";
import { useAlerts, useMarkAlertsRead } from "../api/alerts";
import { Avatar } from "../components/Avatar";
import { Icon, type IconName } from "../components/Icon";
import { LoadMore } from "../components/LoadMore";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { quoted } from "../lib/bidi";
import { timeAgo } from "../lib/time";
import "../styles/bidi.css";

const TEXT: Record<AlertKind, MessageKey> = {
  like: "alerts.liked",
  comment: "alerts.commented",
  follow: "alerts.followed",
  reply: "alerts.replied",
  mention: "alerts.mentioned",
  group_invite: "alerts.groupInvite",
  group_request: "alerts.groupRequest",
};
const ICON: Record<AlertKind, IconName> = {
  like: "heart",
  comment: "comment",
  follow: "me",
  reply: "comment",
  mention: "at",
  group_invite: "people",
  group_request: "people",
};

const PATH: Record<AlertGroup["target"]["type"], (id: string) => string> = {
  post: (id) => `/posts/${id}`,
  group: (id) => `/groups/${id}`,
  person: (id) => `/people/${id}`,
  followers: (id) => `/people/${id}/followers`,
};

/**
 * The server sends sections and folded rows (ADR 0055). A page may go on with the section the last
 * one ended in, so the same section key in a row is drawn as one section.
 */
function joinPages(pages: AlertSection[][]): AlertSection[] {
  const joined: AlertSection[] = [];
  for (const section of pages.flat()) {
    const last = joined.at(-1);
    if (last?.key === section.key) last.groups = [...last.groups, ...section.groups];
    else joined.push({ ...section });
  }
  return joined;
}

export function Alerts() {
  const { t, language } = useI18n();
  const alerts = useAlerts();
  const markRead = useMarkAlertsRead();
  const marked = useRef(false);

  // Kept as first drawn until another page loads, so marking them read doesn't move rows around.
  const sections = useMemo(
    () => joinPages(alerts.data?.pages.map((page) => page.sections) ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [alerts.data?.pages.length, alerts.isSuccess],
  );

  // Opening the page counts as seeing them. The "New" section still shows which ones were new.
  // The server says whether anything is unread, also an alert no row shows (ADR 0061); an older
  // server without `hasUnread` is asked by the rows it sent.
  const firstPage = alerts.data?.pages[0];
  const hasUnread = firstPage?.hasUnread ?? sections.some((s) => s.groups.some((g) => g.unread));
  useEffect(() => {
    if (alerts.isSuccess && !marked.current && hasUnread) {
      marked.current = true;
      markRead.mutate();
    }
  }, [alerts.isSuccess, hasUnread, markRead]);

  const who = (group: AlertGroup) => {
    const names = group.actors.map((a) => a.name);
    if (group.count === 1 || names.length === 1) return <strong dir="auto">{names[0]}</strong>;
    if (group.count === 2)
      return (
        <>
          <strong dir="auto">{names[0]}</strong> {t("alerts.and")} <strong dir="auto">{names[1]}</strong>
        </>
      );
    return (
      <>
        <strong dir="auto">{names[0]}</strong>
        {t("alerts.comma")} <strong dir="auto">{names[1]}</strong>{" "}
        {group.count === 3
          ? t("alerts.otherOne")
          : t("alerts.others").replace("{n}", String(group.count - 2))}
      </>
    );
  };

  // The group's name is what people wrote: its own island inside the sentence (ADR 0071).
  const what = (group: AlertGroup) => {
    const text = t(TEXT[group.kind]);
    if (!text.includes("{group}")) return text;
    const [before, after] = text.split("{group}");
    return (
      <>
        {before}
        <bdi>{group.group?.name ?? ""}</bdi>
        {after}
      </>
    );
  };

  return (
    <>
      <header className="topbar">
        <h1 className="topbar__title">{t("tabs.alerts")}</h1>
      </header>
      <section className="page__body">
        {alerts.isPending && <div className="skeleton conversation" aria-busy="true" />}
        {alerts.isError && <p className="notice">{t("error.generic")}</p>}
        {alerts.isSuccess && sections.length === 0 && (
          <div className="empty">
            <Icon name="alerts" size={40} />
            <h2 className="empty__title">{t("alerts.empty")}</h2>
            <p className="empty__text">{t("alerts.text")}</p>
          </div>
        )}
        {sections.map(({ key: section, groups }) => (
          <section key={section} className="list-section" aria-labelledby={`alerts-${section}`}>
            <h2 id={`alerts-${section}`} className="list-section__title">
              {t(`alerts.section.${section}`)}
            </h2>
            <ul className="conversations">
              {groups.map((group) => {
                const faces = group.actors.slice(0, 2);
                const snippet = group.snippet ? quoted(group.snippet) : null;
                return (
                  <li key={group.key}>
                    <Link
                      to={PATH[group.target.type](group.target.id)}
                      className={`conversation alert-row${group.unread ? " conversation--unread" : ""}`}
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
                        <span className={`alert-kind alert-kind--${group.kind}`} aria-hidden="true">
                          <Icon name={ICON[group.kind]} size={12} />
                        </span>
                      </span>
                      <span className="conversation__text">
                        <span className="alert-row__text">
                          {who(group)} {what(group)}{" "}
                          <span className="conversation__time">{timeAgo(group.latestAt, language)}</span>
                        </span>
                        {snippet && (
                          <span className="conversation__last bidi-line">
                            <bdi dir={snippet.dir}>{snippet.text}</bdi>
                          </span>
                        )}
                      </span>
                      {group.unread && <span className="dot" aria-label={t("alerts.new")} />}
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
