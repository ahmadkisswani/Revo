import type { Group } from "@revo/contracts";
import { EmptyState } from "../components/EmptyState";
import { useState } from "react";
import { Link } from "react-router";
import { useGroups, useMyGroups } from "../api/groups";
import { Icon } from "../components/Icon";
import { useI18n } from "../i18n";
import { useDebounced } from "../hooks/useDebounced";

/** One group in a list: picture (or initial), name, public/private, members. */
export function GroupRow({ group }: { group: Group }) {
  const { t, tn } = useI18n();
  return (
    <li>
      <Link to={`/groups/${group.id}`} className="group-row">
        <span className="group-row__pic" aria-hidden="true">
          {group.photoUrl ? (
            <img src={`${group.photoUrl}?w=320`} alt="" loading="lazy" />
          ) : (
            <Icon name="people" size={24} />
          )}
        </span>
        <span className="group-row__text">
          <strong dir="auto">{group.name}</strong>
          <span>
            {t(group.visibility === "public" ? "group.public" : "group.private")} ·{" "}
            {tn("count.members", group.memberCount)}
            {group.me?.status === "pending" && ` · ${t("group.requested")}`}
            {group.me?.status === "invited" && ` · ${t("group.invited")}`}
          </span>
        </span>
      </Link>
    </li>
  );
}

/** Groups (ADR 0030): yours, search, and suggestions for the cars in your garage. */
export function Groups() {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const q = useDebounced(text.trim(), 250);
  const mine = useMyGroups();
  // Suggestions come without the groups you're in (the server leaves them out, ADR 0054).
  const found = useGroups(q);
  const others = found.data ?? [];
  return (
    <>
      <header className="topbar">
        <Link to="/me" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">{t("group.title")}</h1>
        <Link to="/groups/new" className="button button--signal button--small">
          <Icon name="plus" size={18} />
          {t("group.create")}
        </Link>
      </header>
      <section className="page__body stack">
        <label className="group-search">
          <Icon name="search" size={18} />
          <input
            type="search"
            dir="auto"
            value={text}
            placeholder={t("group.search")}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {!q && (mine.data?.length ?? 0) > 0 && (
          <>
            <h2 className="section-title">{t("group.yours")}</h2>
            <ul className="group-list">
              {mine.data!.map((g) => (
                <GroupRow key={g.id} group={g} />
              ))}
            </ul>
          </>
        )}
        <h2 className="section-title">{t(q ? "group.results" : "group.suggested")}</h2>
        {found.isSuccess && others.length === 0 && (
          <EmptyState
            icon="people"
            title={t("group.none")}
            action={{ to: "/groups/new", label: t("group.create") }}
          />
        )}
        <ul className="group-list">
          {others.map((g) => (
            <GroupRow key={g.id} group={g} />
          ))}
        </ul>
      </section>
    </>
  );
}
