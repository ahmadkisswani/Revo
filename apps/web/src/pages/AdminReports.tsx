import type { AiDecision } from "@revo/contracts";
import { useState } from "react";
import { Link } from "react-router";
import { useAnswerAppeal, useCheckReportsNow, useDecisionLog, useUndoDecision } from "../api/reports";
import { Icon } from "../components/Icon";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { timeAgo } from "../lib/time";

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

/**
 * Admin: what the AI decided on reports and appeals (ADR 0067). Read-only: the AI decides, admins
 * don't act on cases. The super admin can switch on "Emergency undo" to reverse one decision.
 */
export function AdminReports() {
  const { t, language } = useI18n();
  const log = useDecisionLog();
  const check = useCheckReportsNow();
  const undo = useUndoDecision();
  const answer = useAnswerAppeal();
  const [emergency, setEmergency] = useState(false);
  const decisions = log.data?.decisions ?? [];
  const waiting = log.data?.waiting;

  return (
    <>
      <header className="topbar">
        <Link to="/admin" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">{t("admin.reports")}</h1>
        <span aria-hidden="true" />
      </header>
      <section className="page__body admin">
        <section className="admin__card decisions__intro">
          <p className="decisions__lead">
            <Icon name="shield" size={20} />
            {t("decision.intro")}
          </p>
          {waiting && (
            <p className="muted" role="status">
              {t("decision.waiting")
                .replace("{reports}", String(waiting.reports))
                .replace("{appeals}", String(waiting.appeals))}
            </p>
          )}
          <div className="row">
            <button
              type="button"
              className="button button--soft button--small"
              disabled={check.isPending}
              onClick={() => check.mutate()}
            >
              <Icon name="shield" size={18} />
              {t("admin.aiCheckNow")}
            </button>
            {check.data && (
              <span className="muted" role="status">
                {t("decision.ran").replace("{n}", String(check.data.decided + check.data.appeals))}
              </span>
            )}
          </div>
        </section>

        {log.isPending && <div className="skeleton post post--skeleton" aria-busy="true" />}
        {log.isError && <p className="notice">{t("admin.failed")}</p>}

        <section className="admin__card">
          <h2>{t("decision.title")}</h2>
          {log.data && decisions.length === 0 && <p className="muted">{t("decision.none")}</p>}
          <ul className="queue">
            {decisions.map((d) => {
              const href = linkTo(d);
              const scores = Object.entries(d.scores);
              return (
                <li key={d.id} className={`queue__item decision${d.undone ? " decision--undone" : ""}`}>
                  <p className="queue__meta decision__head">
                    <span className={`decision__outcome decision__outcome--${d.outcome}`}>
                      {t(`decision.outcome.${d.outcome}`)}
                    </span>
                    <span className="role-tag">
                      {d.source === "appeal" ? t("decision.appeal") : t(`report.kind.${d.kind}`)}
                    </span>
                    {d.undone && <span className="role-tag">{t("decision.undone")}</span>}
                    <span className="decision__time">{timeAgo(d.decidedAt, language)}</span>
                  </p>
                  <p className="decision__rule">{t(`decision.rule.${d.rule}` as MessageKey)}</p>
                  <p className="queue__meta">
                    {d.category && <>{t(`decision.category.${d.category}` as MessageKey)} · </>}
                    {d.source === "report" &&
                      t("decision.reporters").replace("{n}", String(d.reporters)) + " · "}
                    {d.by === "ai" ? t("decision.byAi") : t("decision.byAdmin")}
                    {" · "}
                    <span dir="ltr">{d.rule}</span>
                  </p>
                  {scores.length > 0 && (
                    <p className="decision__scores" dir="ltr">
                      {scores.map(([flag, score]) => (
                        <span key={flag}>
                          {flag} {score.toFixed(2)}
                        </span>
                      ))}
                    </p>
                  )}
                  <p className="queue__meta decision__links">
                    {d.ownerId && <Link to={`/people/${d.ownerId}`}>{d.ownerName || d.ownerId}</Link>}
                    {href && <Link to={href}>{t("decision.open")}</Link>}
                  </p>
                  {emergency && d.canUndo && (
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
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {log.data?.canUndo && (
          <section className="admin__card decisions__emergency">
            <h2>{t("decision.emergency")}</h2>
            <p className="muted">{t("decision.emergencyText")}</p>
            <label className="row">
              <input type="checkbox" checked={emergency} onChange={(e) => setEmergency(e.target.checked)} />
              {t("decision.emergencyOn")}
            </label>
            {undo.isError && <p className="notice">{t("admin.failed")}</p>}
            <h3>{t("decision.humanAppeals")}</h3>
            <p className="muted">{t("decision.humanAppealsText")}</p>
            {(log.data?.humanAppeals ?? []).length === 0 && (
              <p className="muted">{t("decision.humanNone")}</p>
            )}
            <ul className="queue">
              {(log.data?.humanAppeals ?? []).map((a) => (
                <li key={a.id} className="queue__item">
                  <p className="queue__meta decision__head">
                    <Link to={`/people/${a.accountId}`}>{a.name || a.accountId}</Link>
                    <span className="decision__time">{timeAgo(a.createdAt, language)}</span>
                  </p>
                  <p className="decision__rule">{t(`decision.rule.${a.rule}` as MessageKey)}</p>
                  <p dir="auto">{a.text}</p>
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
        )}
      </section>
    </>
  );
}
