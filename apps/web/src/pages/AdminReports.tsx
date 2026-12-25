import type { AiDecision, AiDecisionLog } from "@revo/contracts";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { useAnswerAppeal, useCheckReportsNow, useDecisionLog, useUndoDecision } from "../api/reports";
import { Icon } from "../components/Icon";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { timeAgo } from "../lib/time";

type Row = AiDecisionLog["decisions"][number];

/** Where a decided thing lives in the app (removed things show "not found"). */
function linkTo(d: AiDecision): string | null {
  if (d.source === "appeal") return null;
  switch (d.kind) {
    case "post":
      return `/posts/${d.targetId}`;
    case "comment":
      return d.parentId ? `/posts/${d.parentId}` : null;
    case "listing":
      return `/market/${d.targetId}`;
    case "person":
      return `/people/${d.targetId}`;
    case "group":
      return `/groups/${d.targetId}`;
    default:
      return null; // private messages: only the log
  }
}

/** The reader's local day of a time, for the day headings. */
const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

/**
 * Admin: what the AI decided on reports and appeals (ADR 0067). Read-only: the AI decides, admins
 * don't act on cases. What needs the super admin (appeals a person must answer) comes first; the
 * emergency undo is folded away at the end.
 */
export function AdminReports() {
  const { t, language } = useI18n();
  const log = useDecisionLog();
  const check = useCheckReportsNow();
  const data = log.data;
  const decisions = useMemo(() => data?.decisions ?? [], [data]);
  const appeals = data?.humanAppeals ?? [];
  const locale = language === "ar" ? "ar-JO-u-nu-latn" : "en";

  // Day headings: today, yesterday, or the date, in the reader's own time zone.
  const [{ today, yesterday }] = useState(() => {
    const now = new Date();
    const before = new Date(now);
    before.setDate(now.getDate() - 1);
    return { today: localDay(now.toISOString()), yesterday: localDay(before.toISOString()) };
  });
  // One heading per day; worked out again only when the list or the language changes.
  const days = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" });
    const label = (iso: string) => {
      const day = localDay(iso);
      if (day === today) return t("decision.day.today");
      if (day === yesterday) return t("decision.day.yesterday");
      return format.format(new Date(iso));
    };
    const out: { label: string; rows: Row[] }[] = [];
    for (const d of decisions) {
      const name = label(d.decidedAt);
      const last = out[out.length - 1];
      if (last?.label === name) last.rows.push(d);
      else out.push({ label: name, rows: [d] });
    }
    return out;
  }, [decisions, locale, t, today, yesterday]);

  return (
    <>
      <header className="topbar">
        <Link to="/admin" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">{t("admin.reports")}</h1>
        <span aria-hidden="true" />
      </header>
      <section className="page__body admin decisions">
        {log.isPending && <div className="skeleton post post--skeleton" aria-busy="true" />}
        {log.isError && <p className="notice">{t("admin.failed")}</p>}

        {appeals.length > 0 && <HumanAppeals appeals={appeals} />}

        {data && (
          <section className="admin__card decisions__summary">
            <p className="decisions__lead">
              <Icon name="shield" size={18} />
              {t("decision.summary")}
            </p>
            <dl className="decisions__tiles">
              <div className="decisions__tile">
                <dt>{t("decision.tile.decided")}</dt>
                <dd>{data.today.decided}</dd>
              </div>
              <div className="decisions__tile">
                <dt>{t("decision.tile.removed")}</dt>
                <dd>{data.today.removed}</dd>
              </div>
              <div className="decisions__tile">
                <dt>{t("decision.tile.waiting")}</dt>
                <dd>{data.waiting.total}</dd>
              </div>
            </dl>
            <div className="decisions__run">
              <button
                type="button"
                className="button button--soft button--small"
                disabled={check.isPending}
                onClick={() => check.mutate()}
              >
                {t("admin.aiCheckNow")}
              </button>
              <span className="muted" role="status">
                {check.data
                  ? t("decision.ran").replace("{n}", String(check.data.decided + check.data.appeals))
                  : data.lastAiAt
                    ? t("decision.lastRun").replace("{time}", timeAgo(data.lastAiAt, language))
                    : t("decision.lastRunNever")}
              </span>
            </div>
          </section>
        )}

        {data && decisions.length === 0 && (
          <section className="admin__card decisions__empty">
            <Icon name="shield" size={28} />
            <h2>{t("decision.emptyTitle")}</h2>
            <p className="muted">{t("decision.emptyText")}</p>
          </section>
        )}

        {days.map((day) => (
          <section key={day.label} className="admin__card decisions__day">
            <h2 className="decisions__day-title">{day.label}</h2>
            <ul className="decisions__list">
              {day.rows.map((d) => (
                <DecisionRow key={d.id} d={d} />
              ))}
            </ul>
          </section>
        ))}

        {data?.canUndo && <Emergency decisions={decisions} />}
      </section>
    </>
  );
}

/** One decision: what happened, why in plain words, the text, the person and one Open link. */
function DecisionRow({ d }: { d: Row }) {
  const { t, language } = useI18n();
  const href = linkTo(d);
  const quiet = d.outcome === "no_action" || d.outcome === "rejected";
  return (
    <li className={`decision${quiet ? " decision--quiet" : ""}${d.undone ? " decision--undone" : ""}`}>
      <p className="decision__head">
        <span className={`decision__outcome decision__outcome--${d.outcome}`}>
          {t(`decision.outcome.${d.outcome}`)}
        </span>
        <span className="decision__type">
          {d.source === "appeal" ? t("decision.appeal") : t(`report.kind.${d.kind}`)}
        </span>
        {d.undone && <span className="decision__type">{t("decision.undone")}</span>}
        <span className="decision__time">{timeAgo(d.decidedAt, language)}</span>
      </p>
      <p className="decision__rule">{t(`decision.rule.${d.rule}` as MessageKey)}</p>
      {d.excerpt && (
        <p className="decision__excerpt" dir="auto">
          {d.excerpt}
        </p>
      )}
      <p className="decision__meta">
        {d.ownerId && (
          <Link to={`/people/${d.ownerId}`} className="decision__person">
            {d.ownerName || t("decision.someone")}
          </Link>
        )}
        {d.category && <span>{t(`decision.category.${d.category}` as MessageKey)}</span>}
        {d.source === "report" && d.reporters > 0 && (
          <span>{t("decision.reporters").replace("{n}", String(d.reporters))}</span>
        )}
        {d.by !== "ai" && <span>{t("decision.byAdmin")}</span>}
        {href && (
          <Link to={href} className="decision__open">
            {t("decision.open")}
          </Link>
        )}
      </p>
    </li>
  );
}

/** Appeals a person must answer (the super admin), first on the page when there are any. */
function HumanAppeals({ appeals }: { appeals: AiDecisionLog["humanAppeals"] }) {
  const { t, language } = useI18n();
  const answer = useAnswerAppeal();
  return (
    <section className="admin__card decisions__appeals" aria-labelledby="human-appeals">
      <h2 id="human-appeals" className="decisions__appeals-title">
        {t("decision.humanAppeals")}
        <span className="decisions__count">{appeals.length}</span>
      </h2>
      <p className="muted">{t("decision.humanAppealsText")}</p>
      <ul className="decisions__list">
        {appeals.map((a) => (
          <li key={a.id} className="decision">
            <p className="decision__head">
              <Link to={`/people/${a.accountId}`} className="decision__person">
                {a.name || t("decision.someone")}
              </Link>
              <span className="decision__time">{timeAgo(a.createdAt, language)}</span>
            </p>
            <p className="decision__rule">{t(`decision.rule.${a.rule}` as MessageKey)}</p>
            <p className="decision__excerpt" dir="auto">
              {a.text}
            </p>
            <div className="row">
              <button
                type="button"
                className="button button--signal button--small"
                disabled={answer.isPending}
                onClick={() => answer.mutate({ id: a.id, accept: true })}
              >
                {t("decision.humanAccept")}
              </button>
              <button
                type="button"
                className="button button--small"
                disabled={answer.isPending}
                onClick={() => answer.mutate({ id: a.id, accept: false })}
              >
                {t("decision.humanReject")}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The super admin's emergency undo: folded away, a switch shows the Undo buttons. */
function Emergency({ decisions }: { decisions: Row[] }) {
  const { t, language } = useI18n();
  const undo = useUndoDecision();
  const [on, setOn] = useState(false);
  const undoable = decisions.filter((d) => d.canUndo);
  return (
    <details className="admin__card decisions__emergency">
      <summary className="decisions__emergency-title">
        <Icon name="warning" size={18} />
        <span>{t("decision.emergency")}</span>
        <span className="decisions__chevron" aria-hidden="true">
          ›
        </span>
      </summary>
      <p className="muted">{t("decision.emergencyText")}</p>
      <label className="switch-row">
        <span>{t("decision.emergencyOn")}</span>
        <input type="checkbox" role="switch" checked={on} onChange={(e) => setOn(e.target.checked)} />
      </label>
      {undo.isError && <p className="notice">{t("admin.failed")}</p>}
      {on && (
        <ul className="decisions__list">
          {undoable.length === 0 && <li className="muted">{t("decision.nothingToUndo")}</li>}
          {undoable.map((d) => (
            <li key={d.id} className="decision">
              <p className="decision__head">
                <span className={`decision__outcome decision__outcome--${d.outcome}`}>
                  {t(`decision.outcome.${d.outcome}`)}
                </span>
                <span>{d.ownerName || t("decision.someone")}</span>
                <span className="decision__time">{timeAgo(d.decidedAt, language)}</span>
              </p>
              <p className="decision__rule">{t(`decision.rule.${d.rule}` as MessageKey)}</p>
              {d.excerpt && (
                <p className="decision__excerpt" dir="auto">
                  {d.excerpt}
                </p>
              )}
              <button
                type="button"
                className="button button--outline button--small decision__undo"
                disabled={undo.isPending}
                onClick={() => {
                  if (window.confirm(t("decision.undoConfirm"))) undo.mutate(d.id);
                }}
              >
                {t("decision.undo")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
