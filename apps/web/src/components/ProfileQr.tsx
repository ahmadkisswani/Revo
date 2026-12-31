import { encode } from "uqr";
import { tokenValue } from "../lib/tokens";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePublicOrigin } from "../api/config";
import { useI18n } from "../i18n";
import { Avatar } from "./Avatar";
import { Icon } from "./Icon";

type Person = { id: string; name: string; username: string; avatarUrl?: string | null };

/**
 * Share profile (Instagram reference, ADR 0044): a full-screen card in Revo orange with a QR code
 * for the profile link, made inside the app (no outside service sees the link). Share, copy the
 * link, or download the card as an image for a car meet or a sticker. Close with ✕, Escape or back.
 */
export function ProfileQr({ person, onClose }: { person: Person; onClose: () => void }) {
  const { t } = useI18n();
  const origin = usePublicOrigin();
  const link = `${origin}/people/${person.id}`;
  const qr = useMemo(() => encode(link, { ecc: "Q" }), [link]);
  const [copied, setCopied] = useState(false);
  const closed = useRef(false);

  function close() {
    if (closed.current) return;
    closed.current = true;
    if (history.state?.revoQr) history.back();
    onClose();
  }
  useEffect(() => {
    history.pushState({ revoQr: true }, "");
    const onBack = () => ((closed.current = true), onClose());
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("popstate", onBack);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("popstate", onBack);
      document.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copy = () =>
    navigator.clipboard
      ?.writeText(link)
      .then(() => (setCopied(true), setTimeout(() => setCopied(false), 2000)))
      .catch(() => undefined);
  const share = () => navigator.share?.({ title: person.name, url: link }).catch(() => undefined);
  const download = () => void downloadCard(qr.data, person, t("qr.scan"));

  return createPortal(
    <div className="qr" role="dialog" aria-modal="true" aria-label={t("qr.title")}>
      <button type="button" className="viewer__close qr__close" aria-label={t("app.close")} onClick={close}>
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </button>
      <div className="qr__card">
        <Avatar id={person.id} name={person.name} url={person.avatarUrl ?? undefined} size="large" />
        <strong className="qr__name" dir="auto">
          {person.name}
        </strong>
        <span className="qr__handle" dir="ltr">
          @{person.username}
        </span>
        <QrSvg modules={qr.data} label={t("qr.codeFor").replace("{name}", person.name)} />
        <span className="qr__hint">{t("qr.scan")}</span>
      </div>
      <div className="qr__actions">
        {"share" in navigator && (
          <button type="button" className="qr__action" onClick={share}>
            <span className="qr__icon">
              <Icon name="send" size={22} />
            </span>
            {t("qr.share")}
          </button>
        )}
        <button type="button" className="qr__action" onClick={copy}>
          <span className="qr__icon">
            <Icon name="at" size={22} />
          </span>
          {copied ? t("share.copied") : t("share.copy")}
        </button>
        <button type="button" className="qr__action" onClick={download}>
          <span className="qr__icon">
            <Icon name="download" size={22} />
          </span>
          {t("qr.download")}
        </button>
      </div>
    </div>,
    document.body,
  );
}

/** The QR code as one SVG path: crisp at any size. */
function QrSvg({ modules, label }: { modules: boolean[][]; label: string }) {
  const size = modules.length;
  const d = modules.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  return (
    <svg className="qr__code" viewBox={`-2 -2 ${size + 4} ${size + 4}`} role="img" aria-label={label}>
      {/* Colours: .qr__code in components.css (always black on white, so it scans). */}
      <rect x="-2" y="-2" width={size + 4} height={size + 4} />
      <path d={d} shapeRendering="crispEdges" />
    </svg>
  );
}

/** Draws the card (flat orange, white card, name, QR) to an image and saves it. Colours come from
 *  the design tokens (styles/tokens.css). */
async function downloadCard(modules: boolean[][], person: Person, hint: string) {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const orange = tokenValue("--signal");
  const white = tokenValue("--fixed-white");
  const black = tokenValue("--fixed-black");
  const grey = tokenValue("--fixed-grey");
  const onOrange = tokenValue("--on-signal");
  ctx.fillStyle = orange;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = white;
  ctx.beginPath();
  ctx.roundRect(120, 170, W - 240, H - 340, 56);
  ctx.fill();
  ctx.fillStyle = black;
  ctx.textAlign = "center";
  ctx.font = "800 60px system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif";
  ctx.fillText(person.name, W / 2, 300, W - 320);
  ctx.fillStyle = grey;
  ctx.font = "500 40px system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif";
  ctx.fillText(`@${person.username}`, W / 2, 360);
  const size = modules.length;
  const box = 600;
  const cell = Math.floor(box / size);
  const left = Math.round((W - cell * size) / 2);
  const top = 420;
  ctx.fillStyle = black;
  modules.forEach((row, y) =>
    row.forEach((on, x) => on && ctx.fillRect(left + x * cell, top + y * cell, cell, cell)),
  );
  ctx.fillStyle = grey;
  ctx.font = "500 36px system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif";
  ctx.fillText(hint, W / 2, top + cell * size + 80);
  ctx.fillStyle = onOrange;
  ctx.font = "900 64px system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif";
  ctx.fillText("REVO", W / 2, H - 70);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `revo-${person.username}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
