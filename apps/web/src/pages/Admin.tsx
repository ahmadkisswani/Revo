import type { AdminOverview, DayCount } from "@revo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { api } from "../api/client";
import { Count } from "../components/Count";
import { useI18n } from "../i18n";

/** Fills in missing days with 0, so every chart has the same 30 days. */
function last30(counts: DayCount[]): DayCount[] {
  const byDay = new Map(counts.map((c) => [c.day, c.n]));
  return Array.from({ length: 30 }, (_, i) => {
    const day = new Date(Date.now() - (29 - i) * 86_400_000).toISOString().slice(0, 10);
    return { day, n: byDay.get(day) ?? 0 };
  });
}

/** One series of daily bars, with the total and the latest day; each bar names its day on hover. */
function DayBars({ title, counts }: { title: string; counts: DayCount[] }) {
  const days = last30(counts);
  const max = Math.max(1, ...days.map((d) => d.n));
  const total = days.reduce((sum, d) => sum + d.n, 0);
  const w = 300;
  const h = 80;
  const bar = w / days.length;
  return (
    <figure className="admin__chart">
      <figcaption>
        <span>{title}</span>
        <strong>
          <Count n={total} />
        </strong>
      </figcaption>
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${title}: ${total} in 30 days`}>
        <line x1="0" x2={w} y1={h - 0.5} y2={h - 0.5} className="admin__axis" />
        {days.map((d, i) => {
          const height = (d.n / max) * (h - 4);
          return (
            <g key={d.day}>
              <title>{`${d.day}: ${d.n}`}</title>
              <rect x={i * bar} y={0} width={bar} height={h} className="admin__hit" />
              {d.n > 0 && (
                <rect
                  x={i * bar + 1}
                  y={h - height}
                  width={bar - 2}
                  height={height}
                  rx={2}
                  className="admin__bar"
                />
              )}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** A ranked list with a bar behind each number: countries, devices, apps. */
function Ranked({
  title,
  rows,
  label,
  value,
}: {
  title: string;
  rows: { name: string; n: number }[];
  label?: (name: string) => string;
  value?: (n: number) => string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <section className="admin__card">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p className="field__hint">—</p>
      ) : (
        <ol className="admin__ranked">
          {rows.map((row) => (
            <li key={row.name}>
              <span className="admin__ranked-bar" style={{ inlineSize: `${(row.n / max) * 100}%` }} />
              <span>{label ? label(row.name) : row.name}</span>
              <strong>{value ? value(row.n) : <Count n={row.n} />}</strong>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const regionName = (code: string, language: string) => {
  try {
    return code === "XX" ? "?" : (new Intl.DisplayNames([language], { type: "region" }).of(code) ?? code);
  } catch {
    return code;
  }
};

/** The admin dashboard (ADR 0025): users, places, devices, content and health, last 30 days. */
export function Admin() {
  const { t, language } = useI18n();
  const data = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: () => api<AdminOverview>("GET", "/admin/overview"),
    refetchInterval: 5 * 60_000,
  });
  const o = data.data;
  const health = o?.health ?? [];
  const requests = health.reduce((s, h) => s + h.requests, 0);
  const errors = health.reduce((s, h) => s + h.errors, 0);
  const sampledMs = health.filter((h) => h.avgMs > 0);
  const avgMs = sampledMs.length
    ? Math.round(sampledMs.reduce((s, h) => s + h.avgMs, 0) / sampledMs.length)
    : 0;

  return (
    <>
      <header className="topbar">
        <Link to="/me" className="topbar__back">
          ‹
        </Link>
        <h1 className="topbar__title">{t("admin.title")}</h1>
        <Link to="/admin/reports" className="button button--small">
          {t("admin.reports")}
        </Link>
      </header>
      <section className="page__body admin">
        {data.isPending && <div className="skeleton post post--skeleton" aria-busy="true" />}
        {data.isError && (
          <p className="notice" role="alert">
            {t("error.generic")}
          </p>
        )}
        {o && (
          <>
            <div className="admin__tiles">
              {(
                [
                  ["admin.users", o.users.total],
                  ["admin.today", o.users.today],
                  ["admin.week", o.users.week],
                  ["admin.month", o.users.month],
                ] as const
              ).map(([key, value]) => (
                <div key={key} className="admin__tile">
                  <strong>
                    <Count n={value} />
                  </strong>
                  <span>{t(key)}</span>
                </div>
              ))}
            </div>

            <section className="admin__card">
              <h2>{t("admin.growth")}</h2>
              <div className="admin__charts">
                <DayBars title={t("admin.signUps")} counts={o.users.signUps} />
                <DayBars title={t("admin.active")} counts={o.users.active} />
              </div>
            </section>

            <div className="admin__grid">
              <Ranked
                title={t("admin.countries")}
                rows={o.countries}
                label={(c) => regionName(c, language)}
              />
              <Ranked title={t("admin.platforms")} rows={o.platforms} />
              <Ranked title={t("admin.apps")} rows={o.apps} />
            </div>

            <section className="admin__card">
              <h2>{t("admin.content")}</h2>
              <div className="admin__charts">
                <DayBars title={t("admin.posts")} counts={o.content.posts} />
                <DayBars title={t("admin.likes")} counts={o.content.likes} />
                <DayBars title={t("admin.comments")} counts={o.content.comments} />
                <DayBars title={t("admin.listings")} counts={o.content.listings} />
                <DayBars title={t("admin.messages")} counts={o.content.messages} />
              </div>
            </section>

            <section className="admin__card">
              <h2>{t("admin.health")}</h2>
              <div className="admin__tiles">
                <div className="admin__tile">
                  <strong>
                    <Count n={requests} />
                  </strong>
                  <span>{t("admin.requests")}</span>
                </div>
                <div className={`admin__tile${errors > 0 ? " admin__tile--bad" : ""}`}>
                  <strong>
                    <Count n={errors} />
                  </strong>
                  <span>{t("admin.errors")}</span>
                </div>
                <div className="admin__tile">
                  <strong>{avgMs} ms</strong>
                  <span>{t("admin.speed")}</span>
                </div>
              </div>
              <p className="field__hint">{t("admin.healthNote")}</p>
            </section>
            <Ranked
              title={t("admin.databases")}
              rows={o.databases.map((d) => ({ name: d.name, n: d.bytes }))}
              value={(bytes) =>
                `${(bytes / 1024 / 1024).toFixed(1)} MB, ${((bytes / 10e9) * 100).toFixed(2)}%`
              }
            />
            <p className="field__hint">
              {t("admin.updated")} {new Date(o.generatedAt).toLocaleTimeString(language)}
            </p>
          </>
        )}
      </section>
    </>
  );
}
