import type { PushPrefs } from "@revo/contracts";
import { usePushPrefs, usePushState, useSavePushPrefs, useTurnPush } from "../api/push";
import { useI18n } from "../i18n";

const SWITCHES = ["messages", "comments", "likes", "follows", "groups"] as const;
const HOURS = Array.from({ length: 24 }, (_, h) => h);

/** Settings → Notifications (ADR 0032). */
export function NotificationsPanel() {
  const { t } = useI18n();
  const state = usePushState();
  const turn = useTurnPush();
  const prefs = usePushPrefs();
  const save = useSavePushPrefs();
  const p = prefs.data;
  const set = (change: Partial<PushPrefs>) => {
    // The phone's own time zone, so quiet hours follow the person when they travel.
    if (p) save.mutate({ ...p, ...change, tzOffset: -new Date().getTimezoneOffset() });
  };
  const on = state.data === "on";
  const failed = turn.error?.message;

  return (
    <div className="notify">
      {state.data === "unsupported" && <p className="notice">{t("push.unsupported")}</p>}
      {state.data === "install-first" && <p className="notice">{t("push.installFirst")}</p>}
      {state.data === "blocked" && <p className="notice">{t("push.blocked")}</p>}
      {(state.data === "on" || state.data === "off") && (
        <label className="switch-row">
          <span>
            <strong>{t("push.onThisPhone")}</strong>
            <small className="muted">{on ? t("push.onText") : t("push.offText")}</small>
          </span>
          <input
            type="checkbox"
            role="switch"
            checked={on}
            disabled={turn.isPending}
            onChange={(e) => turn.mutate(e.target.checked)}
          />
        </label>
      )}
      {failed && (
        <p className="notice">
          {t(
            failed === "push.denied"
              ? "push.blocked"
              : failed === "push.notReady"
                ? "push.notReady"
                : "push.failed",
          )}
        </p>
      )}

      {p && (
        <fieldset className="notify__list">
          <legend>{t("push.tellMe")}</legend>
          {SWITCHES.map((key) => (
            <label key={key} className="switch-row">
              <span>{t(`push.kind.${key}`)}</span>
              <input
                type="checkbox"
                role="switch"
                checked={p[key]}
                onChange={(e) => set({ [key]: e.target.checked })}
              />
            </label>
          ))}
          <label className="switch-row">
            <span>
              {t("push.quiet")}
              <small className="muted">{t("push.quietText")}</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={p.quiet}
              onChange={(e) => set({ quiet: e.target.checked })}
            />
          </label>
          {p.quiet && (
            <div className="row notify__hours">
              <label>
                {t("push.from")}{" "}
                <select value={p.quietFrom} onChange={(e) => set({ quietFrom: Number(e.target.value) })}>
                  {HOURS.map((h) => (
                    <option key={h} value={h}>{`${h}:00`}</option>
                  ))}
                </select>
              </label>
              <label>
                {t("push.to")}{" "}
                <select value={p.quietTo} onChange={(e) => set({ quietTo: Number(e.target.value) })}>
                  {HOURS.map((h) => (
                    <option key={h} value={h}>{`${h}:00`}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </fieldset>
      )}
      <p className="muted notify__privacy">{t("push.privacy")}</p>
    </div>
  );
}
