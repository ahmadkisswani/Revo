import type { ReportGroup } from "@revo/contracts";
import { useState } from "react";
import { Link } from "react-router";
import {
  useCheckReportsNow,
  useDecideAppeal,
  useDecideReport,
  useReportQueue,
  useSuspend,
} from "../api/reports";
import { Icon } from "../components/Icon";
import { useI18n } from "../i18n";

/** Where a reported thing lives in the app, so the admin can look at it first. */
function linkTo(r: ReportGroup): string | null {
  switch (r.kind) {
    case "post":
      return `/posts/${r.targetId}`;
    case "comment":
      return r.parentId ? `/posts/${r.parentId}` : null;
    case "listing":
      return `/market/${r.targetId}`;
    case "person":
      return `/people/${r.targetId}`;
    case "group":
      return `/groups/${r.targetId}`;
    default:
      return null; // private messages: the admin reads the reported text here only
  }
}

/** Admin: reports from people and appeals against suspensions (ADR 0031). */
export function AdminReports() {
  const { t } = useI18n();
  const queue = useReportQueue();
  const decide = useDecideReport();
  const suspend = useSuspend();
  const appeal = useDecideAppeal();
  const check = useCheckReportsNow();
  const [suspending, setSuspending] = useState<string | null>(null);
  const busy = decide.isPending || suspend.isPending || appeal.isPending;
  const reports = queue.data?.reports ?? [];
  const appeals = queue.data?.appeals ?? [];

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
        {queue.isPending && <div className="skeleton post post--skeleton" aria-busy="true" />}
        {queue.isError && <p className="notice">{t("admin.failed")}</p>}

        <section className="admin__card">
          <h2>
            {t("admin.appeals")} ({appeals.length})
          </h2>
          {queue.data && appeals.length === 0 && <p className="muted">{t("admin.noAppeals")}</p>}
          <ul className="queue">
            {appeals.map((a) => (
              <li key={a.id} className="queue__item">
                <p className="queue__meta">
                  <Link to={`/people/${a.accountId}`}>{a.name || a.accountId}</Link>
                  {" · "}
                  {t("admin.strikes").replace("{n}", String(a.strikes))}
                </p>
                <p dir="auto">{a.text}</p>
                <div className="row">
                  <button
                    type="button"
                    className="button button--signal button--small"
                    disabled={busy}
                    onClick={() => appeal.mutate({ id: a.id, accept: true })}
                  >
                    {t("admin.liftSuspension")}
                  </button>
                  <button
                    type="button"
                    className="button button--small"
                    disabled={busy}
                    onClick={() => appeal.mutate({ id: a.id, accept: false })}
                  >
                    {t("admin.keepSuspension")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="admin__card">
          <h2>
            {t("admin.reports")} ({reports.length})
          </h2>
          <div className="row">
            <button
              type="button"
              className="button button--soft button--small"
              disabled={check.isPending || reports.length === 0}
              onClick={() => check.mutate()}
            >
              <Icon name="shield" size={18} />
              {t("admin.aiCheckNow")}
            </button>
            {check.data && (
              <span className="muted" role="status">
                {t("admin.aiRemoved").replace("{n}", String(check.data.removed))}
              </span>
            )}
          </div>
          {queue.data && reports.length === 0 && <p className="muted">{t("admin.noReports")}</p>}
          <ul className="queue">
            {reports.map((r) => {
              const href = linkTo(r);
              const key = `${r.kind}:${r.targetId}`;
              return (
                <li key={key} className="queue__item">
                  <p className="queue__meta">
                    <span className="role-tag">{t(`report.kind.${r.kind}`)}</span>{" "}
                    {t("admin.reportCount").replace("{n}", String(r.count))}
                    {" · "}
                    {r.reasons.map((reason) => t(`report.reason.${reason as "spam"}`)).join(", ")}
                  </p>
                  <p className="queue__snippet" dir="auto">
                    {href ? <Link to={href}>{r.snippet || "—"}</Link> : r.snippet || "—"}
                  </p>
                  {r.ai && (
                    <p className={`queue__ai queue__ai--${r.ai.verdict}`}>
                      <Icon name="shield" size={16} />
                      {r.ai.verdict === "clean"
                        ? t("admin.aiClean")
                        : t("admin.aiFlagged").replace("{flags}", r.ai.flags.join(", "))}
                    </p>
                  )}
                  {r.notes && (
                    <p className="muted" dir="auto">
                      “{r.notes}”
                    </p>
                  )}
                  <p className="queue__meta">
                    {t("admin.by")} <Link to={`/people/${r.ownerId}`}>{r.ownerName || r.ownerId}</Link>
                  </p>
                  <div className="queue__actions">
                    {r.kind !== "person" && (
                      <button
                        type="button"
                        className="button button--danger button--small"
                        disabled={busy}
                        onClick={() =>
                          decide.mutate({
                            kind: r.kind,
                            targetId: r.targetId,
                            parentId: r.parentId,
                            action: "remove",
                          })
                        }
                      >
                        {t("admin.remove")}
                      </button>
                    )}
                    <button
                      type="button"
                      className="button button--small"
                      disabled={busy}
                      onClick={() =>
                        decide.mutate({
                          kind: r.kind,
                          targetId: r.targetId,
                          parentId: r.parentId,
                          action: "dismiss",
                        })
                      }
                    >
                      {t("admin.dismiss")}
                    </button>
                    <button
                      type="button"
                      className="button button--outline button--small"
                      disabled={busy}
                      onClick={() => setSuspending(suspending === key ? null : key)}
                    >
                      {t("admin.suspend")}
                    </button>
                  </div>
                  {suspending === key && (
                    <div className="row">
                      {[1, 3, 7, 30, 0].map((days) => (
                        <button
                          key={days}
                          type="button"
                          className="button button--small"
                          disabled={busy}
                          onClick={() =>
                            suspend.mutate(
                              { accountId: r.ownerId, days },
                              { onSuccess: () => setSuspending(null) },
                            )
                          }
                        >
                          {days === 0 ? t("admin.forGood") : t("admin.days").replace("{n}", String(days))}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </section>
    </>
  );
}
