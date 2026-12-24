import type { PersonSummary } from "@revo/contracts";
import { Link } from "react-router";
import { useBlocked, useToggleBlock } from "../api/people";
import { useI18n } from "../i18n";
import { Avatar } from "./Avatar";

/** Settings › Blocked: everyone you blocked, with Unblock (ADR 0018). */
export function BlockedPeople() {
  const { t } = useI18n();
  const blocked = useBlocked();
  if (blocked.isPending) return <div className="skeleton post post--skeleton" aria-busy="true" />;
  if (blocked.isError) return <p className="notice">{t("error.generic")}</p>;
  return (
    <div className="stack">
      <p className="field__hint">{t("blocked.intro")}</p>
      {blocked.data.length === 0 ? (
        <p className="field__hint">{t("blocked.none")}</p>
      ) : (
        <ul className="rows">
          {blocked.data.map((person) => (
            <BlockedRow key={person.id} person={person} />
          ))}
        </ul>
      )}
    </div>
  );
}

function BlockedRow({ person }: { person: PersonSummary }) {
  const { t } = useI18n();
  const toggle = useToggleBlock(person.id);
  return (
    <li className="blocked-row">
      <Link to={`/people/${person.id}`} className="blocked-row__who">
        <Avatar id={person.id} name={person.displayName} size="small" />
        <span dir="auto">{person.displayName}</span>
      </Link>
      <button
        type="button"
        className="button button--soft button--small"
        disabled={toggle.isPending}
        onClick={() => toggle.mutate(false)}
      >
        {t("blocked.unblock")}
      </button>
    </li>
  );
}
