import { useState } from "react";
import { useMyStanding } from "../api/reports";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { AppealForm } from "./AppealForm";

/**
 * Settings › My account standing (ADR 0067): what was decided about my content and account, the
 * rule in plain words, and what one more strike would do. Never who reported. Each recent strike
 * or warning can be appealed.
 */
export function MyStanding() {
  const { t, language } = useI18n();
  const standing = useMyStanding();
  const [appealing, setAppealing] = useState<string | null>(null);
  const data = standing.data;
  const date = (iso: string) =>
    new Date(iso).toLocaleDateString(language === "ar" ? "ar-JO-u-nu-latn" : "en", { dateStyle: "medium" });

  if (standing.isPending) return <div className="skeleton post post--skeleton" aria-busy="true" />;
  if (!data) return <p className="notice">{t("admin.failed")}</p>;
  return (
    <div className="standing">
      <section className="standing__summary">
        <p className="standing__strikes">{t("standing.strikes").replace("{n}", String(data.strikes30))}</p>
        <p className="muted">
          {data.suspendedUntil
            ? data.suspendedUntil.startsWith("9999")
              ? t("suspended.banned")
              : t("standing.suspendedUntil").replace("{date}", date(data.suspendedUntil))
            : t(`standing.next.${data.next}`)}
        </p>
      </section>
      {data.decisions.length === 0 && <p className="muted">{t("standing.none")}</p>}
      <ul className="queue">
        {data.decisions.map((d) => (
          <li key={d.id} className={`queue__item decision${d.undone ? " decision--undone" : ""}`}>
            <p className="queue__meta decision__head">
              <span className={`decision__outcome decision__outcome--${d.outcome}`}>
                {t(`decision.outcome.${d.outcome}`)}
              </span>
              {d.source === "report" && <span className="role-tag">{t(`report.kind.${d.kind}`)}</span>}
              {d.undone && <span className="role-tag">{t("decision.undone")}</span>}
              <span className="decision__time">{date(d.decidedAt)}</span>
            </p>
            <p className="decision__rule">{t(`decision.rule.${d.rule}` as MessageKey)}</p>
            {d.excerpt && (
              <blockquote className="standing__excerpt" dir="auto">
                {d.excerpt}
              </blockquote>
            )}
            {d.category && (
              <p className="queue__meta">{t(`decision.category.${d.category}` as MessageKey)}</p>
            )}
            {d.canAppeal &&
              (appealing === d.id ? (
                <AppealForm decisionId={d.id} startOpen />
              ) : (
                <button
                  type="button"
                  className="button button--small decision__appeal"
                  onClick={() => setAppealing(d.id)}
                >
                  {t("appeal.open")}
                </button>
              ))}
          </li>
        ))}
      </ul>
      <p className="field__hint">{t("standing.note")}</p>
    </div>
  );
}
