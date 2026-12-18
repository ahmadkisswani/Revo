import { NavLink, Outlet } from "react-router";
import { Icon, type IconName } from "../components/Icon";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";

const TABS: { to: string; label: MessageKey; icon: IconName }[] = [
  { to: "/home", label: "tabs.home", icon: "home" },
  { to: "/post", label: "tabs.post", icon: "post" },
  { to: "/alerts", label: "tabs.alerts", icon: "alerts" },
  { to: "/me", label: "tabs.me", icon: "me" },
];

/**
 * Signed-in layout. Phones: the screen, then four tabs at the bottom.
 * Wider screens: the same tabs become a side menu and the page gets room to breathe.
 */
export function AppShell() {
  const { t } = useI18n();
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
            <Icon name={tab.icon} />
            {t(tab.label)}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
