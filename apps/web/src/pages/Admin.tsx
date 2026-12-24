import type { AdminOverview, AdminRanked, AdminSeries } from "@revo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../api/client";
import { useSession } from "../api/session";
import { Count } from "../components/Count";
import { useI18n } from "../i18n";

function Trend({ change }: { change: number | null }) {
  const { t } = useI18n();
  if (change === null) return null;
  const kind = change > 0 ? "up" : change < 0 ? "down" : "flat";
  return (
    <span className={`admin__trend admin__trend--${kind}`} title={t("admin.vsPrevWeek")}>
      {change > 0 ? "▲" : change < 0 ? "▼" : "•"} {Math.abs(change)}%
    </span>
  );
}

/** One series of daily bars: the 30-day total (or daily average), the weekly trend, first and last day. */
function DayBars({ title, series, average }: { title: string; series: AdminSeries; average?: boolean }) {
  const { t, language } = useI18n();
  const days = series.days;
  const max = Math.max(1, ...days.map((d) => d.n));
  // People active per day can't be added up (the same person comes back): show the daily average.
  const total = average ? series.dailyAverage : series.total;
  const w = 300;
  const h = 64;
  const bar = w / days.length;
  const short = (day: string) =>
    new Date(`${day}T12:00:00Z`).toLocaleDateString(language, { day: "numeric", month: "short" });
  return (
    <figure className="admin__chart">
      <figcaption>
        <span>{title}</span>
        <span className="admin__chart-total">
          <strong>
            <Count n={total} />
          </strong>
          {average && <small>{t("admin.perDay")}</small>}
          <Trend change={series.weekChange} />
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${title}: ${total}`}>
        <line x1="0" x2={w} y1={h - 0.5} y2={h - 0.5} className="admin__axis" />
        {days.map((d, i) => {
          const height = Math.max(d.n > 0 ? 2 : 0, (d.n / max) * (h - 4));
          return (
            <g key={d.day}>
              <title>{`${short(d.day)}: ${d.n}`}</title>
              <rect x={i * bar} y={0} width={bar} height={h} className="admin__hit" />
              {d.n > 0 && (
                <rect
                  x={i * bar + 1}
                  y={h - height}
                  width={bar - 2}
                  height={height}
                  rx={1.5}
                  className="admin__bar"
                />
              )}
            </g>
          );
        })}
      </svg>
      <div className="admin__chart-days" aria-hidden="true">
        <span>{short(days[0]!.day)}</span>
        <span>{short(days[days.length - 1]!.day)}</span>
      </div>
    </figure>
  );
}

/**
 * A ranked list (countries, devices, apps): the top five and "Other", each with its share of
 * the people active this month and a thin bar. "Show all" opens the full list.
 */
function Ranked({
  title,
  list,
  label,
}: {
  title: string;
  /** Rows with their shares, worked out by the API. */
  list: AdminRanked;
  label?: (name: string) => string;
}) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const top = all ? list.rows : list.top;
  const other = all ? null : list.other;
  const line = (key: string, name: string, n: number, share: number, bar: number, muted = false) => (
    <li key={key} className={muted ? "admin__ranked-other" : undefined}>
      <span className="admin__ranked-name" dir="auto">
        {name}
      </span>
      <span className="admin__ranked-value">
        <strong>
          <Count n={n} />
        </strong>
        <span>{share}%</span>
      </span>
      <span className="admin__ranked-track" aria-hidden="true">
        <span style={{ inlineSize: `${bar}%` }} />
      </span>
    </li>
  );
  return (
    <section className="admin__card">
      <h2>
        {title}
        {list.rows.length > 0 && <span className="admin__count">{list.rows.length}</span>}
      </h2>
      {list.rows.length === 0 ? (
        <p className="field__hint">—</p>
      ) : (
        <ol className="admin__ranked">
          {top.map((row) => line(row.name, label ? label(row.name) : row.name, row.n, row.share, row.bar))}
          {other &&
            line(
              "other",
              t("admin.other").replace("{n}", String(other.count)),
              other.n,
              other.share,
              other.bar,
              true,
            )}
        </ol>
      )}
      {list.other && (
        <button type="button" className="admin__more" onClick={() => setAll(!all)}>
          {t(all ? "admin.showLess" : "admin.showAll")}
        </button>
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

/** Product names as people know them. */
const PLATFORMS: Record<string, string> = {
  ios: "iPhone / iPad",
  android: "Android",
  windows: "Windows",
  mac: "Mac",
  linux: "Linux",
  other: "Other",
};

/** A ratio from the API, shown with one decimal ("0" when there was nothing to divide by). */
const oneDecimal = (n: number | null) => (n === null ? "0" : n.toFixed(1));

/** The admin dashboard (ADR 0025, 0047): people, where they are, what they do, health. */
export function Admin() {
  const { t, language } = useI18n();
  const isSuper = useSession().data?.adminRole === "super";
  const data = useQuery({
    queryKey: ["admin", "overview"],
    queryFn: () => api<AdminOverview>("GET", "/admin/overview"),
    refetchInterval: 5 * 60_000,
  });
  const o = data.data;
  const a = o?.analysis;

  return (
    <>
      <header className="topbar">
        <Link to="/settings" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">{t("admin.title")}</h1>
        <span className="admin__head-links">
          {isSuper && (
            <Link to="/admin/admins" className="button button--small button--soft">
              {t("admins.title")}
            </Link>
          )}
          <Link to="/admin/reports" className="button button--small">
            {t("admin.reports")}
          </Link>
        </span>
      </header>
      <section className="page__body admin">
        {data.isPending && <div className="skeleton post post--skeleton" aria-busy="true" />}
        {data.isError && (
          <p className="notice" role="alert">
            {t("error.generic")}
          </p>
        )}
        {o && a && (
          <>
            <div className="admin__tiles">
              <Tile label={t("admin.users")} value={<Count n={o.users.total} />}>
                <Trend change={a.signUps.weekChange} />
              </Tile>
              <Tile label={t("admin.newUsers")} value={<Count n={a.signUps.total} />} />
              <Tile label={t("admin.today")} value={<Count n={o.users.today} />} />
              <Tile label={t("admin.month")} value={<Count n={o.users.month} />} />
              <Tile
                label={t("admin.stickiness")}
                value={`${a.stickiness}%`}
                hint={t("admin.stickinessHint")}
              />
              <Tile label={t("admin.week")} value={<Count n={o.users.week} />} />
            </div>

            <section className="admin__card admin__wide">
              <h2>{t("admin.growth")}</h2>
              <div className="admin__charts">
                <DayBars title={t("admin.signUps")} series={a.signUps} />
                <DayBars title={t("admin.active")} series={a.active} average />
              </div>
            </section>

            <div className="admin__grid">
              <Ranked
                title={t("admin.countries")}
                list={a.countries}
                label={(c) => regionName(c, language)}
              />
              <Ranked
                title={t("admin.platforms")}
                list={a.platforms}
                label={(name) => PLATFORMS[name] ?? name}
              />
              <Ranked
                title={t("admin.apps")}
                list={a.apps}
                label={(name) =>
                  name === "web" ? t("admin.appWeb") : name === "phone-app" ? t("admin.appPhone") : name
                }
              />
            </div>

            <section className="admin__card admin__wide">
              <h2>{t("admin.content")}</h2>
              <div className="admin__tiles admin__tiles--flat admin__tiles--three">
                <Tile label={t("admin.postsPerActive")} value={oneDecimal(a.ratios.postsPerActive)} />
                <Tile label={t("admin.likesPerPost")} value={oneDecimal(a.ratios.likesPerPost)} />
                <Tile label={t("admin.commentsPerPost")} value={oneDecimal(a.ratios.commentsPerPost)} />
              </div>
              <div className="admin__charts">
                <DayBars title={t("admin.posts")} series={a.posts} />
                <DayBars title={t("admin.likes")} series={a.likes} />
                <DayBars title={t("admin.comments")} series={a.comments} />
                <DayBars title={t("admin.messages")} series={a.messages} />
                <DayBars title={t("admin.listings")} series={a.listings} />
              </div>
            </section>

            <section className="admin__card admin__wide">
              <h2>{t("admin.health")}</h2>
              <div className="admin__tiles admin__tiles--flat admin__tiles--four">
                <Tile label={t("admin.requests")} value={<Count n={a.health.requests} />} />
                <Tile
                  label={t("admin.errorRate")}
                  value={`${a.health.errorRate === null ? "0" : a.health.errorRate.toFixed(2)}%`}
                  bad={a.health.errors > 0}
                  hint={t("admin.errorsCount").replace("{n}", String(a.health.errors))}
                />
                <Tile label={t("admin.speed")} value={<bdi dir="ltr">{a.health.avgMs} ms</bdi>} />
                <Tile
                  label={t("admin.storage")}
                  value={`${a.storage.usedPercent.toFixed(1)}%`}
                  bad={a.storage.nearFull}
                  hint={t("admin.storageHint").replace(
                    "{mb}",
                    (a.storage.biggestBytes / 1024 / 1024).toFixed(1),
                  )}
                />
              </div>
              <p className="field__hint">{t("admin.healthNote")}</p>
            </section>
            <p className="field__hint admin__wide">
              {t("admin.updated")} {new Date(o.generatedAt).toLocaleTimeString(language)}
            </p>
          </>
        )}
      </section>
    </>
  );
}

function Tile({
  label,
  value,
  hint,
  bad,
  children,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  bad?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className={`admin__tile${bad ? " admin__tile--bad" : ""}`}>
      <span>{label}</span>
      <strong>
        {value} {children}
      </strong>
      {hint && <small>{hint}</small>}
    </div>
  );
}
