import type { AdminOverview, DayCount } from "@revo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { api } from "../api/client";
import { useSession } from "../api/session";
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

const sum = (days: DayCount[]) => days.reduce((s, d) => s + d.n, 0);

/** Last 7 days against the 7 before, in percent; null when there is nothing to compare. */
export function weekChange(counts: DayCount[]): number | null {
  const days = last30(counts);
  const recent = sum(days.slice(-7));
  const before = sum(days.slice(-14, -7));
  if (before === 0) return null;
  return Math.round(((recent - before) / before) * 100);
}

/** A ranked list cut to the top few, the rest folded into one "Other" row. */
export function topAndOther<T extends { name: string; n: number }>(rows: T[], keep: number) {
  if (rows.length <= keep + 1) return { top: rows, other: null };
  const rest = rows.slice(keep);
  return { top: rows.slice(0, keep), other: { count: rest.length, n: rest.reduce((s, r) => s + r.n, 0) } };
}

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

/** One series of daily bars: the 30-day total, the weekly trend, first and last day. */
function DayBars({ title, counts, average }: { title: string; counts: DayCount[]; average?: boolean }) {
  const { t, language } = useI18n();
  const days = last30(counts);
  const max = Math.max(1, ...days.map((d) => d.n));
  // People active per day can't be added up (the same person comes back): show the daily average.
  const total = average ? Math.round(sum(days) / days.length) : sum(days);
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
          <Trend change={weekChange(counts)} />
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
  rows,
  of,
  label,
}: {
  title: string;
  rows: { name: string; n: number }[];
  /** What the share is measured against (people active this month). */
  of: number;
  label?: (name: string) => string;
}) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const { top, other } = all ? { top: rows, other: null } : topAndOther(rows, 5);
  const base = Math.max(1, of, ...rows.map((r) => r.n));
  const line = (key: string, name: string, n: number, muted = false) => (
    <li key={key} className={muted ? "admin__ranked-other" : undefined}>
      <span className="admin__ranked-name" dir="auto">
        {name}
      </span>
      <span className="admin__ranked-value">
        <strong>
          <Count n={n} />
        </strong>
        <span>{Math.round((n / base) * 100)}%</span>
      </span>
      <span className="admin__ranked-track" aria-hidden="true">
        <span style={{ inlineSize: `${Math.min(100, (n / base) * 100)}%` }} />
      </span>
    </li>
  );
  return (
    <section className="admin__card">
      <h2>
        {title}
        {rows.length > 0 && <span className="admin__count">{rows.length}</span>}
      </h2>
      {rows.length === 0 ? (
        <p className="field__hint">—</p>
      ) : (
        <ol className="admin__ranked">
          {top.map((row) => line(row.name, label ? label(row.name) : row.name, row.n))}
          {other && line("other", t("admin.other").replace("{n}", String(other.count)), other.n, true)}
        </ol>
      )}
      {rows.length > 6 && (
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

const ratio = (a: number, b: number) => (b > 0 ? (a / b).toFixed(1) : "0");
const percent = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);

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
  const health = o?.health ?? [];
  const requests = health.reduce((s, h) => s + h.requests, 0);
  const errors = health.reduce((s, h) => s + h.errors, 0);
  const sampledMs = health.filter((h) => h.avgMs > 0);
  const avgMs = sampledMs.length
    ? Math.round(sampledMs.reduce((s, h) => s + h.avgMs, 0) / sampledMs.length)
    : 0;
  const biggestDb = o ? Math.max(0, ...o.databases.map((d) => d.bytes)) : 0;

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
        {o && (
          <>
            <div className="admin__tiles">
              <Tile label={t("admin.users")} value={<Count n={o.users.total} />}>
                <Trend change={weekChange(o.users.signUps)} />
              </Tile>
              <Tile label={t("admin.newUsers")} value={<Count n={sum(o.users.signUps)} />} />
              <Tile label={t("admin.today")} value={<Count n={o.users.today} />} />
              <Tile label={t("admin.month")} value={<Count n={o.users.month} />} />
              <Tile
                label={t("admin.stickiness")}
                value={`${percent(o.users.today, o.users.month)}%`}
                hint={t("admin.stickinessHint")}
              />
              <Tile label={t("admin.week")} value={<Count n={o.users.week} />} />
            </div>

            <section className="admin__card admin__wide">
              <h2>{t("admin.growth")}</h2>
              <div className="admin__charts">
                <DayBars title={t("admin.signUps")} counts={o.users.signUps} />
                <DayBars title={t("admin.active")} counts={o.users.active} average />
              </div>
            </section>

            <div className="admin__grid">
              <Ranked
                title={t("admin.countries")}
                rows={o.countries}
                of={o.users.month}
                label={(c) => regionName(c, language)}
              />
              <Ranked
                title={t("admin.platforms")}
                rows={o.platforms}
                of={o.users.month}
                label={(name) => PLATFORMS[name] ?? name}
              />
              <Ranked
                title={t("admin.apps")}
                rows={o.apps}
                of={o.users.month}
                label={(name) =>
                  name === "web" ? t("admin.appWeb") : name === "phone-app" ? t("admin.appPhone") : name
                }
              />
            </div>

            <section className="admin__card admin__wide">
              <h2>{t("admin.content")}</h2>
              <div className="admin__tiles admin__tiles--flat admin__tiles--three">
                <Tile label={t("admin.postsPerActive")} value={ratio(sum(o.content.posts), o.users.month)} />
                <Tile
                  label={t("admin.likesPerPost")}
                  value={ratio(sum(o.content.likes), sum(o.content.posts))}
                />
                <Tile
                  label={t("admin.commentsPerPost")}
                  value={ratio(sum(o.content.comments), sum(o.content.posts))}
                />
              </div>
              <div className="admin__charts">
                <DayBars title={t("admin.posts")} counts={o.content.posts} />
                <DayBars title={t("admin.likes")} counts={o.content.likes} />
                <DayBars title={t("admin.comments")} counts={o.content.comments} />
                <DayBars title={t("admin.messages")} counts={o.content.messages} />
                <DayBars title={t("admin.listings")} counts={o.content.listings} />
              </div>
            </section>

            <section className="admin__card admin__wide">
              <h2>{t("admin.health")}</h2>
              <div className="admin__tiles admin__tiles--flat admin__tiles--four">
                <Tile label={t("admin.requests")} value={<Count n={requests} />} />
                <Tile
                  label={t("admin.errorRate")}
                  value={`${requests > 0 ? ((errors / requests) * 100).toFixed(2) : "0"}%`}
                  bad={errors > 0}
                  hint={t("admin.errorsCount").replace("{n}", String(errors))}
                />
                <Tile label={t("admin.speed")} value={<bdi dir="ltr">{avgMs} ms</bdi>} />
                <Tile
                  label={t("admin.storage")}
                  value={`${((biggestDb / 10e9) * 100).toFixed(1)}%`}
                  bad={biggestDb > 8e9}
                  hint={t("admin.storageHint").replace("{mb}", (biggestDb / 1024 / 1024).toFixed(1))}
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
