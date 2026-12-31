import type { SignedInDevice } from "@revo/contracts";
import { useState } from "react";
import { useDevices, useSignOutDevices } from "../api/devices";
import { useI18n } from "../i18n";
import { Icon } from "./Icon";
import "../styles/devices.css";

/**
 * Settings › Devices, like the phone app's: where I am signed in (GET /auth/devices), sign out
 * one of them (DELETE /auth/devices/:id), or all the others. This browser is first and can't be
 * signed out here (that is Sign out).
 */
export function DevicesPanel() {
  const { t, language } = useI18n();
  const devices = useDevices();
  const signOut = useSignOutDevices();
  const [asking, setAsking] = useState<{ devices: SignedInDevice[]; all: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  if (devices.isPending) return <div className="skeleton post post--skeleton" aria-busy="true" />;
  if (devices.isError)
    return (
      <div className="stack">
        <p className="notice">{t("error.generic")}</p>
        <button type="button" className="button" onClick={() => void devices.refetch()}>
          {t("app.retry")}
        </button>
      </div>
    );

  const list = [...devices.data.devices].sort((a, b) => Number(b.current) - Number(a.current));
  const others = list.filter((d) => !d.current);
  const date = (iso: string) =>
    new Date(iso).toLocaleDateString(language === "ar" ? "ar-JO-u-nu-latn" : "en", { dateStyle: "medium" });

  const confirm = (which: SignedInDevice[]) => {
    setAsking(null);
    setProblem(null);
    signOut.mutate(
      which.map((d) => d.id),
      {
        onSuccess: (failed) => {
          if (failed === 0) return;
          setProblem(
            which.length === 1 ? t("devices.failedOne") : t("devices.failed").replace("{n}", String(failed)),
          );
        },
      },
    );
  };

  return (
    <div className="stack devices">
      <p className="field__hint">{t("devices.intro")}</p>
      <ul className="rows">
        {list.map((device) => (
          <li key={device.id} className="device-row" data-testid={`device-${device.id}`}>
            <span className="device-row__icon" aria-hidden="true">
              <Icon name={device.app ? "phone" : "globe"} size={22} />
            </span>
            <span className="device-row__text">
              <bdi className="device-row__name">{device.name}</bdi>
              <span className="device-row__meta">
                {[
                  device.current ? t("devices.this") : t(device.app ? "devices.app" : "devices.browser"),
                  t("devices.lastSeen").replace("{date}", date(device.lastSeenAt)),
                ].join(" · ")}
              </span>
            </span>
            {device.current ? (
              <span className="device-row__current">
                <Icon name="shield" size={18} />
                <span className="visually-hidden">{t("devices.current")}</span>
              </span>
            ) : (
              <button
                type="button"
                className="button button--small device-row__out"
                disabled={signOut.isPending}
                aria-label={`${t("devices.signOut")}: ${device.name}`}
                onClick={() => setAsking({ devices: [device], all: false })}
              >
                {t("devices.signOut")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {others.length === 0 ? (
        <p className="field__hint">{t("devices.onlyThis")}</p>
      ) : (
        <button
          type="button"
          className="button button--block device-row__out"
          disabled={signOut.isPending}
          onClick={() => setAsking({ devices: others, all: true })}
        >
          {t("devices.signOutOthers")}
        </button>
      )}
      {problem && (
        <p className="notice" role="alert">
          {problem}
        </p>
      )}

      {asking && (
        <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="devices-ask">
          <button
            type="button"
            className="sheet__backdrop"
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => setAsking(null)}
          />
          <div className="sheet__panel">
            <h2 id="devices-ask" className="sheet__title">
              {t(asking.all ? "devices.signOutOthers" : "devices.signOut")}
            </h2>
            <p>
              {asking.all
                ? t("devices.askOthers")
                : t("devices.ask").replace("{name}", asking.devices[0]!.name)}
            </p>
            <button
              type="button"
              className="button button--danger button--block"
              onClick={() => confirm(asking.devices)}
            >
              {t(asking.all ? "devices.signOutOthers" : "devices.signOut")}
            </button>
            <button type="button" className="button button--block" onClick={() => setAsking(null)}>
              {t("app.cancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
