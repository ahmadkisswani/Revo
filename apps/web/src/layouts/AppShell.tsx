import { NavLink, Outlet } from "react-router";
import { Icon, type IconName } from "../components/Icon";

const TABS: { to: string; label: string; icon: IconName }[] = [
  { to: "/home", label: "Home", icon: "home" },
  { to: "/post", label: "Post", icon: "post" },
  { to: "/alerts", label: "Alerts", icon: "alerts" },
  { to: "/me", label: "Me", icon: "me" },
];

/** Signed-in layout: the screen, then four tabs. Labels are always visible. */
export function AppShell() {
  return (
    <div className="app-frame">
      <main className="page">
        <Outlet />
      </main>
      <nav className="tabbar" aria-label="Main">
        {TABS.map((tab) => (
          <NavLink key={tab.to} to={tab.to} className="tabbar__link">
            <Icon name={tab.icon} />
            {tab.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
