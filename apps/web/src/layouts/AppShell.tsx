import { WelcomeBack } from "../components/WelcomeBack";
import { UpdateBar } from "../components/UpdateBar";
import { BirthYearPrompt } from "../components/BirthYearPrompt";
import { useChatUnread } from "../api/chats";
import { Suspense } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { useUnreadAlerts } from "../api/alerts";
import { useLiveUpdates } from "../api/live";
import { useUnreadCount } from "../api/market";
import { Icon, type IconName } from "../components/Icon";
import { InstallHint } from "../components/InstallHint";
import { SuspendedBanner } from "../components/SuspendedBanner";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";

const TABS: { to: string; label: MessageKey; icon: IconName }[] = [
  { to: "/home", label: "tabs.home", icon: "home" },
  { to: "/market", label: "tabs.market", icon: "market" },
  { to: "/alerts", label: "tabs.alerts", icon: "alerts" },
  { to: "/inbox", label: "tabs.inbox", icon: "inbox" },
  { to: "/me", label: "tabs.me", icon: "me" },
];

/**
 * Signed-in layout. Phones: the screen, then five tabs at the bottom.
 * Wider screens: the same tabs become a side menu and the page gets room to breathe.
 */
export function AppShell() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  // Inside a conversation the message box gets the whole bottom, like other chat apps.
  const inConversation = /^\/(chats|inbox)\/[^/]+$/.test(pathname);
  // The admin dashboard uses the full desktop width for its columns.
  const wide = pathname.startsWith("/admin");
  useLiveUpdates();
  const unreadMessages = useUnreadCount();
  const unreadChats = useChatUnread();
  const unreadAlerts = useUnreadAlerts();
  const badges: Record<string, number | undefined> = {
    "/inbox":
      (unreadMessages.data ?? 0) + (unreadChats.data?.count ?? 0) + (unreadChats.data?.requests ?? 0) ||
      undefined,
    "/alerts": unreadAlerts.data,
  };
  return (
    <div className={`app-frame shell${inConversation ? " shell--no-tabs" : ""}${wide ? " shell--wide" : ""}`}>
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
