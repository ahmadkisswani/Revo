import { MoreMenu } from "../components/MoreMenu";
import { ReportSheet } from "../components/ReportSheet";
import type { GroupMember, GroupMemberAction } from "@revo/contracts";
import { useState } from "react";
import { Link, useParams } from "react-router";
import {
  useGroup,
  useGroupAction,
  useGroupMembers,
  useGroupPhoto,
  useGroupPosts,
  useModerate,
} from "../api/groups";
import { Avatar } from "../components/Avatar";
import { GroupPhoto } from "../components/GroupPhoto";
import { Icon } from "../components/Icon";
import { LoadMore } from "../components/LoadMore";
import { PostCard } from "../components/PostCard";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";

type Tab = "posts" | "about" | "members";

/** Menu labels for what the server says you may do to a member (ADR 0054). */
const ACTION_LABELS: Record<GroupMemberAction, MessageKey> = {
  approve: "group.approve",
  reject: "group.reject",
  unban: "group.unban",
  mute: "group.mute",
  unmute: "group.unmute",
  remove: "group.remove",
  ban: "group.ban",
  member: "group.makeMember",
  moderator: "group.makeModerator",
  owner: "group.makeOwner",
};

/** One member, with the actions the server says you may take on them. */
function MemberRow({ groupId, member }: { groupId: string; member: GroupMember }) {
  const { t } = useI18n();
  const moderate = useModerate(groupId);
  const actions = member.actions ?? [];
  return (
    <li className="member-row">
      <Link to={`/people/${member.id}`} className="member-row__who">
        <Avatar id={member.id} name={member.name} url={member.avatarUrl} size="small" />
        <span dir="auto">{member.name}</span>
        {member.role !== "member" && (
          <span className="role-tag">{t(member.role === "owner" ? "group.owner" : "group.moderator")}</span>
        )}
      </Link>
      {actions.length > 0 && (
        <select
          className="field__input member-row__act"
          aria-label={t("group.manage")}
          value=""
          disabled={moderate.isPending}
          onChange={(e) => {
            const action = e.target.value;
            if (!action) return;
            if (["ban", "owner", "remove"].includes(action) && !window.confirm(t("group.sure"))) return;
            moderate.mutate({ target: member.id, action, hours: 24 });
          }}
        >
          <option value="">{t("group.manage")}</option>
          {actions.map((action) => (
            <option key={action} value={action}>
              {t(ACTION_LABELS[action])}
            </option>
          ))}
        </select>
      )}
    </li>
  );
}

/** A group: join or leave, its posts, about and rules, and members (with moderator tools). */
export function GroupPage() {
  const { id = "" } = useParams();
  const { t, tn } = useI18n();
  const group = useGroup(id);
  const [reporting, setReporting] = useState(false);
  const g = group.data;
  const [tab, setTab] = useState<Tab>("posts");
  const action = useGroupAction(id);
  const isMod = !!g?.me?.canModerate;
  const photo = useGroupPhoto();
  const posts = useGroupPosts(id, !!g?.canRead && tab === "posts");
  const members = useGroupMembers(id, "active", !!g?.canRead && tab === "members");
  const pending = useGroupMembers(id, "pending", isMod && tab === "members");
  const banned = useGroupMembers(id, "banned", isMod && tab === "members");
  const list = posts.data?.pages.flatMap((p) => p.items) ?? [];
  const active = g?.me?.status === "active";

  return (
    <>
      <header className="topbar">
        <Link to="/groups" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title" dir="auto">
          {g?.name ?? ""}
        </h1>
        {isMod ? (
          <Link to={`/groups/${id}/edit`} className="icon-button" aria-label={t("group.edit")}>
            <Icon name="edit" size={22} />
          </Link>
        ) : g ? (
          <MoreMenu
            label={t("profile.more")}
            items={[{ label: t("report.report"), danger: true, onSelect: () => setReporting(true) }]}
          />
        ) : (
          <span aria-hidden="true" />
        )}
      </header>
      {reporting && (
        <ReportSheet target={{ kind: "group", targetId: id }} onClose={() => setReporting(false)} />
      )}
      <section className="page__body stack">
        {group.isError && <p className="notice">{t("group.notFound")}</p>}
        {g && (
          <>
            {/* Header: photo beside the name and facts, then the actions, then the tabs. */}
            <div className="group-head">
              <GroupPhoto
                url={g.photoUrl}
                busy={photo.isPending}
                onPick={isMod ? (blob) => photo.mutate({ groupId: id, photo: blob }) : undefined}
              />
              <div className="group-head__info">
                <h2 className="group-head__name">
                  {/* Follows the page direction; the name itself is isolated (Latin or Arabic). */}
                  <bdi>{g.name}</bdi>
                </h2>
                <p className="group-head__meta">
                  {t(g.visibility === "public" ? "group.public" : "group.private")} ·{" "}
                  {tn("count.members", g.memberCount)}
                  {g.make && (
                    <>
                      {" · "}
                      <bdi>{[g.make, g.model].filter(Boolean).join(" ").toUpperCase()}</bdi>
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="group-head__actions">
              {!g.me && (
                <button
                  type="button"
                  className="button button--signal button--small"
                  disabled={action.isPending}
                  onClick={() => action.mutate("join")}
                >
                  {t(g.visibility === "public" ? "group.join" : "group.ask")}
                </button>
              )}
              {g.me?.status === "invited" && (
                <button
                  type="button"
                  className="button button--signal button--small"
                  onClick={() => action.mutate("join")}
                >
                  {t("group.acceptInvite")}
                </button>
              )}
              {g.me?.status === "pending" && (
                <button type="button" className="button button--small" onClick={() => action.mutate("leave")}>
                  {t("group.cancelRequest")}
                </button>
              )}
              {active && (
                <>
                  <Link to={`/post/new?group=${id}`} className="button button--signal button--small">
                    <Icon name="plus" size={18} />
                    {t("group.write")}
                  </Link>
                  {g.me?.role !== "owner" && (
                    <button
                      type="button"
                      className="button button--small"
                      onClick={() => window.confirm(t("group.sure")) && action.mutate("leave")}
                    >
                      {t("group.leave")}
                    </button>
                  )}
                </>
              )}
            </div>
            {g.me?.muted && <p className="field__hint">{t("group.youMuted")}</p>}

            <div className="ig-tabs group-tabs" role="tablist" aria-label={g.name}>
              {(["posts", "about", "members"] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={tab === item}
                  className="ig-tabs__tab group-tabs__tab"
                  onClick={() => setTab(item)}
                >
                  {t(`group.tab.${item}` as never)}
                </button>
              ))}
            </div>

            {tab === "about" && (
              <div className="stack">
                <p dir="auto" className="pre-line">
                  {g.about || t("group.noAbout")}
                </p>
                {g.rules && (
                  <>
                    <h2 className="section-title">{t("group.rules")}</h2>
                    <p dir="auto" className="pre-line">
                      {g.rules}
                    </p>
                  </>
                )}
              </div>
            )}

            {tab !== "about" && !g.canRead && (
              <div className="empty">
                <Icon name="key" size={36} />
                <p className="empty__text">{t("group.privateLocked")}</p>
              </div>
            )}

            {tab === "posts" && g.canRead && (
              <>
                {posts.isSuccess && list.length === 0 && <p className="field__hint">{t("group.noPosts")}</p>}
                {list.map((post) => (
                  <PostCard key={post.id} post={post} />
                ))}
                <LoadMore
                  hasMore={!!posts.hasNextPage}
                  loading={posts.isFetchingNextPage}
                  onMore={() => posts.fetchNextPage()}
                />
              </>
            )}

            {tab === "members" && g.canRead && (
              <>
                {isMod && (pending.data?.length ?? 0) > 0 && (
                  <>
                    <h2 className="section-title">{t("group.requests")}</h2>
                    <ul className="member-list">
                      {pending.data!.map((m) => (
                        <MemberRow key={m.id} groupId={id} member={m} />
                      ))}
                    </ul>
                  </>
                )}
                <ul className="member-list">
                  {members.data?.map((m) => (
                    <MemberRow key={m.id} groupId={id} member={m} />
                  ))}
                </ul>
                {isMod && (banned.data?.length ?? 0) > 0 && (
                  <>
                    <h2 className="section-title">{t("group.banned")}</h2>
                    <ul className="member-list">
                      {banned.data!.map((m) => (
                        <MemberRow key={m.id} groupId={id} member={m} />
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
          </>
        )}
      </section>
    </>
  );
}
