import type { MessageKey } from "../i18n/en";

export type LegalKind = "privacy" | "terms" | "help";

/**
 * The Privacy, Terms and Help pages: which texts, in which order. The phone app shows the same
 * texts in the same order (apps/mobile/lib/features/legal). Each section is "<id>.title" and
 * "<id>.body"; a body line that starts with "• " is a list item.
 */
export const LEGAL: Record<
  LegalKind,
  { title: MessageKey; intro: MessageKey; sections: string[]; dated: boolean }
> = {
  privacy: {
    title: "privacy.title",
    intro: "privacy.intro",
    dated: true,
    sections: [
      "privacy.collect",
      "privacy.why",
      "privacy.where",
      "privacy.share",
      "privacy.keep",
      "privacy.rights",
      "privacy.children",
      "privacy.ai",
      "privacy.security",
      "privacy.changes",
    ],
  },
  terms: {
    title: "terms.title",
    intro: "terms.intro",
    dated: true,
    sections: [
      "terms.who",
      "terms.content",
      "terms.rules",
      "terms.market",
      "terms.safety",
      "terms.groups",
      "terms.end",
      "terms.liability",
      "terms.law",
      "terms.changes",
    ],
  },
  help: {
    title: "help.title",
    intro: "help.intro",
    dated: false,
    sections: [
      "help.post",
      "help.market",
      "help.groups",
      "help.report",
      "help.standing",
      "help.devices",
      "help.delete",
      "help.install",
    ],
  },
};

/** A body as paragraphs and lists: consecutive "• " lines make one list. */
export function blocks(body: string): ({ kind: "p"; text: string } | { kind: "ul"; items: string[] })[] {
  const out: ({ kind: "p"; text: string } | { kind: "ul"; items: string[] })[] = [];
  for (const line of body.split("\n")) {
    if (line.startsWith("• ")) {
      const last = out[out.length - 1];
      if (last?.kind === "ul") last.items.push(line.slice(2));
      else out.push({ kind: "ul", items: [line.slice(2)] });
    } else if (line.trim()) out.push({ kind: "p", text: line });
  }
  return out;
}
