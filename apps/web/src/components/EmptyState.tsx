import { Link } from "react-router";
import { Icon, type IconName } from "./Icon";

/**
 * One empty-list pattern for every screen (ADR 0072): an icon, a short title, an optional line
 * of text and at most one action. Styles: .empty in components.css.
 */
export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: IconName;
  title: string;
  text?: string;
  action?: { to: string; label: string };
}) {
  return (
    <section className="empty">
      <span className="empty__icon" aria-hidden="true">
        <Icon name={icon} size={32} />
      </span>
      <h2 className="empty__title">{title}</h2>
      {text && <p className="empty__text">{text}</p>}
      {action && (
        <Link to={action.to} className="button button--signal">
          {action.label}
        </Link>
      )}
    </section>
  );
}
