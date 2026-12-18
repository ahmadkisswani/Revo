import { NavLink, Outlet } from "react-router";
import { useUnreadCount } from "../api/market";
import { Icon, type IconName } from "../components/Icon";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";

const TABS: { to: string; label: MessageKey; icon: IconName }[] = [
  { to: "/home", label: "tabs.home", icon: "home" },
  { to: "/market", label: "tabs.market", icon: "market" },
  { to: "/inbox", label: "tabs.inbox", icon: "inbox" },
  { to: "/me", label: "tabs.me", icon: "me" },
];

/**
 * Signed-in layout. Phones: the screen, then four tabs at the bottom.
 * Wider screens: the same tabs become a side menu and the page gets room to breathe.
 */
export function AppShell() {
  const { t } = useI18n();
  const unread = useUnreadCount();
  return (
    <div className="app-frame shell">
      <main className="page shell__main">
        <Outlet />
      </main>
      <nav className="tabbar" aria-label={t("tabs.main")}>
        <span className="tabbar__brand wordmark" aria-hidden="true">
          REVO
        </span>
        {TABS.map((tab) => (
          <NavLink key={tab.to} to={tab.to} className="tabbar__link">
            <span className="tabbar__icon">
              <Icon name={tab.icon} />
              {tab.to === "/inbox" && (unread.data ?? 0) > 0 && (
                <span className="tabbar__badge">{unread.data}</span>
              )}
            </span>
            {t(tab.label)}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
