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

/** Signed-in layout: the screen, then four tabs. Labels are always visible. */
export function AppShell() {
  const { t } = useI18n();
  return (
    <div className="app-frame">
      <main className="page">
        <Outlet />
      </main>
      <nav className="tabbar" aria-label={t("tabs.main")}>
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
