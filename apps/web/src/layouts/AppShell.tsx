import { WelcomeBack } from "../components/WelcomeBack";
import { UpdateBar } from "../components/UpdateBar";
import { BirthYearPrompt } from "../components/BirthYearPrompt";
import { useInboxBadge } from "../api/inbox";
import { Suspense } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { useUnreadAlerts } from "../api/alerts";
import { useLiveUpdates } from "../api/live";
import { Icon, type IconName } from "../components/Icon";
import { InstallHint } from "../components/InstallHint";
import { SuspendedBanner } from "../components/SuspendedBanner";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { useAppliedTheme } from "../lib/theme";
import { showsTabs } from "./tabs";

const TABS: { to: string; label: MessageKey; icon: IconName }[] = [
  { to: "/home", label: "tabs.home", icon: "home" },
  { to: "/market", label: "tabs.market", icon: "market" },
  { to: "/alerts", label: "tabs.alerts", icon: "alerts" },
  { to: "/inbox", label: "tabs.inbox", icon: "inbox" },
  { to: "/me", label: "tabs.me", icon: "me" },
];

/**
 * Signed-in layout. Phones: the screen, then a solid bar of five tabs (icon + name) at the bottom.
 * Wider screens: the same tabs become a side menu and the page gets room to breathe.
 */
export function AppShell() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  // Conversations and form screens get the whole screen on phones (layouts/tabs.ts).
  const noTabs = !showsTabs(pathname);
  // The admin dashboard uses the full desktop width for its columns.
  const wide = pathname.startsWith("/admin");
  useLiveUpdates();
  useAppliedTheme();
  const unreadInbox = useInboxBadge();
  const unreadAlerts = useUnreadAlerts();
  const badges: Record<string, number | undefined> = {
    "/inbox": unreadInbox.data || undefined,
    "/alerts": unreadAlerts.data,
  };
  return (
    <div className={`app-frame shell${noTabs ? " shell--no-tabs" : ""}${wide ? " shell--wide" : ""}`}>
      <main className="page shell__main">
        <SuspendedBanner />
        <Suspense fallback={<div className="page__body" aria-busy="true" />}>
          <Outlet />
        </Suspense>
        <InstallHint />
        <BirthYearPrompt />
        <UpdateBar />
        <WelcomeBack />
      </main>
      <nav className="tabbar" aria-label={t("tabs.main")}>
        <span className="tabbar__brand wordmark" aria-hidden="true">
          REVO
        </span>
        {TABS.map((tab) => (
          <NavLink key={tab.to} to={tab.to} className="tabbar__link">
            <span className="tabbar__icon">
              <Icon name={tab.icon} />
              {(badges[tab.to] ?? 0) > 0 && (
                <span className="tabbar__badge">{Math.min(badges[tab.to]!, 99)}</span>
              )}
            </span>
            <span className="tabbar__label">{t(tab.label)}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
