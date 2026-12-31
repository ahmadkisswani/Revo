import { Link } from "react-router";
import { useI18n } from "../i18n";
import type { LegalKind } from "../lib/legal";
import "../styles/legal.css";

/** Privacy · Terms · Help, for the sign-in and sign-up screens and the foot of each page. */
export function LegalLinks({ current }: { current?: LegalKind }) {
  const { t } = useI18n();
  return (
    <nav className="legal-links" aria-label={t("legal.links")}>
      {(["privacy", "terms", "help"] as const).map((kind) => (
        <Link key={kind} to={`/${kind}`} aria-current={current === kind ? "page" : undefined}>
          {t(`legal.${kind}`)}
        </Link>
      ))}
    </nav>
  );
}
