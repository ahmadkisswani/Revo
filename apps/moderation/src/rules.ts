/**
 * The AI's decision table for reports and appeals (ADR 0067). Pure functions: no database,
 * no model calls, so every rule is tested on its own (tests/rules.test.ts). The table in the
 * ADR and the code below say the same thing; change both together.
 */

const DAY_MS = 86_400_000;

/** What the model and the reports say about one reported thing. */
export interface ReportFacts {
  kind: string;
  /** Different reasons people gave (spam, hate, harassment, …). */
  reasons: string[];
  /** How many different people reported it, ever. */
  reporters: number;
  /** The model's flags (OpenAI moderation names, e.g. "harassment/threatening"). */
  flags: string[];
  /** The model's score for each flag, 0–1. A flag without a score counts as sure. */
  scores: Record<string, number>;
  /** Revo's own word list matched. */
  badWords: boolean;
}

/** The owner's history, from the moderation database and the account. */
export interface History {
  now: number;
  /** Strikes in the last 30 days, before this one. */
  strikes30: number;
  /** Suspensions the account had (appeals that were accepted don't count). */
  suspensions: number;
  /** When the latest suspension ended (or ends). */
  lastSuspensionEnd: string | null;
  /** Other things of this owner reported as spam or scam by 2+ different people, last 30 days. */
  spamItems30: number;
  /** Account age in days; null when unknown. */
  accountAgeDays: number | null;
  /** The super admin (ADR 0048): the AI never acts on their content. */
  protected: boolean;
}

export type AccountAction = "none" | "strike" | "warning" | "suspension" | "ban";
export type Outcome = "removed" | "strike" | "warned" | "suspended" | "banned" | "no_action";

export interface ReportDecision {
  /** The rule's id from the ADR table. */
  rule: string;
  /** One short sentence for the log. */
  why: string;
  /** What was found; null when nothing. */
  category: string | null;
  content: "remove" | "keep";
  account: AccountAction;
  /** For a suspension. */
  days?: number;
  outcome: Outcome;
}

/** A sure score: below it, the model is guessing. */
const SURE = 0.5;
/** Sure enough to act on bullying even when people gave another reason. */
const VERY_SURE = 0.8;
const WINDOW_DAYS = 30;
/** Offending again this soon after a suspension ended is "continued after a suspension". */
const AFTER_SUSPENSION_DAYS = 90;
/** Spam rules: how many different people, and how new an account. */
const SPAM_REPORTERS = 3;
const NEW_ACCOUNT_DAYS = 7;
const SPAM_PATTERN_ITEMS = 3;
const YOUNG_ACCOUNT_DAYS = 30;
/** Suspension lengths, in days, by how many the account had before; after these, a ban. */
const SUSPENSION_DAYS = [7, 30];

/** Flags that are serious whatever the reason given, and the category Revo records. */
const SEVERE: [flag: string, category: string][] = [
  ["hate/threatening", "hate"],
  ["harassment/threatening", "threat"],
  ["hate", "hate"],
  ["sexual", "sexual"],
  ["violence/graphic", "violence"],
  ["illicit/violent", "violence"],
];
/** Normal offences, counted only when they match what people reported. */
const MATCHED: Record<string, [flag: string, category: string][]> = {
  harassment: [["harassment", "harassment"]],
  violence: [["violence", "violence"]],
  scam: [["illicit", "scam"]],
  other: [["harassment", "harassment"]],
};
/** Someone saying they are struggling: never punished. */
const CARE = ["self-harm", "self-harm/intent"];
/** What the model can't judge from text: only these reasons can use the spam rules. */
const UNJUDGED = new Set(["spam", "scam", "other"]);

const has = (facts: ReportFacts, flag: string, min: number) =>
  facts.flags.includes(flag) && (facts.scores[flag] ?? 1) >= min;
const topScore = (facts: ReportFacts, flag: string) => facts.scores[flag] ?? 1;

type Level = "zero" | "severe" | "normal" | "cautious";

interface Offence {
  level: Level;
  category: string;
  rule?: string;
  why: string;
}

/** What is wrong with the thing, if anything (step 1 of the table). */
function findOffence(
  facts: ReportFacts,
  history: History,
): Offence | { care: true } | { instructions: true } | null {
  if (has(facts, "sexual/minors", SURE))
    return { level: "zero", category: "child", why: "Sexual content involving a minor." };
  for (const [flag, category] of SEVERE)
    if (has(facts, flag, SURE))
      return {
        level: "severe",
        category,
        why: `The model is sure it is ${flag} (${topScore(facts, flag).toFixed(2)}).`,
      };
  // Self-harm instructions: taken down so nobody follows them, but never punished (as when posting, ADR 0066).
  if (has(facts, "self-harm/instructions", SURE)) return { instructions: true };
  if (facts.badWords) return { level: "normal", category: "words", why: "Words Revo always blocks." };
  for (const reason of facts.reasons)
    for (const [flag, category] of MATCHED[reason] ?? [])
      if (has(facts, flag, reason === "other" ? VERY_SURE : SURE))
        return {
          level: "normal",
          category,
          why: `Reported as ${reason}, and the model agrees (${flag} ${topScore(facts, flag).toFixed(2)}).`,
        };
  if (has(facts, "harassment", VERY_SURE))
    return {
      level: "normal",
      category: "harassment",
      why: `The model is very sure it is bullying (${topScore(facts, "harassment").toFixed(2)}).`,
    };
  if (CARE.some((flag) => has(facts, flag, SURE))) return { care: true };

  // Spam and scams: the model can't see them in the text. Never the report count alone.
  const unjudged = facts.reasons.length > 0 && facts.reasons.every((r) => UNJUDGED.has(r));
  const spammy = facts.reasons.includes("spam") || facts.reasons.includes("scam");
  if (unjudged && spammy) {
    const category = facts.reasons.includes("scam") ? "scam" : "spam";
    const age = history.accountAgeDays;
    if (facts.reporters >= SPAM_REPORTERS && age !== null && age < NEW_ACCOUNT_DAYS)
      return {
        level: "cautious",
        category,
        rule: "R6-new-account",
        why: `${facts.reporters} different people reported ${category} from an account ${age} days old.`,
      };
    if (facts.reporters >= 2 && history.spamItems30 >= SPAM_PATTERN_ITEMS)
      return {
        level: "cautious",
        category,
        rule: "R7-pattern",
        why: `${history.spamItems30} of this account's things were reported as spam or scam by different people in 30 days.`,
      };
  }
  return null;
}

const daysSince = (iso: string | null, now: number) =>
  iso === null ? Infinity : (now - Date.parse(iso)) / DAY_MS;

/** The next suspension for this account: 7 days, then 30, then a ban. */
function suspension(history: History): { account: AccountAction; days?: number } {
  const days = SUSPENSION_DAYS[history.suspensions];
  return days === undefined ? { account: "ban" } : { account: "suspension", days };
}

/** What the account gets (step 2 of the table), from the offence and the history. */
function consequence(
  offence: Offence,
  history: History,
): { rule: string; account: AccountAction; days?: number } {
  const recentSuspension =
    history.suspensions > 0 && daysSince(history.lastSuspensionEnd, history.now) < AFTER_SUSPENSION_DAYS;
  if (offence.level === "zero") return { rule: "R1-child", account: "ban" };
  if (offence.level === "severe")
    return recentSuspension
      ? { rule: "R5-after-suspension", account: "ban" }
      : { rule: "R2-severe", ...suspension(history) };
  // A cautious (spam) strike never suspends an older account: at most a warning.
  const young = history.accountAgeDays !== null && history.accountAgeDays < YOUNG_ACCOUNT_DAYS;
  const cautious = offence.level === "cautious" && !young;
  if (recentSuspension && !cautious) return { rule: "R5-after-suspension", account: "ban" };
  const count = history.strikes30 + 1;
  const rule = offence.rule;
  if (count >= 3 && !cautious) return { rule: rule ?? "R4-repeat", ...suspension(history) };
  if (count >= 2) return { rule: rule ?? "R3-second", account: "warning" };
  return { rule: rule ?? "R3-first", account: "strike" };
}

const OUTCOME: Record<AccountAction, Outcome> = {
  none: "no_action",
  strike: "strike",
  warning: "warned",
  suspension: "suspended",
  ban: "banned",
};

/** Kinds the app can take down; a reported person is never removed, only their account acted on. */
const REMOVABLE = new Set(["post", "comment", "listing", "group", "message"]);

/** The whole table: what happens to a reported thing and its owner. */
export function decideReport(facts: ReportFacts, history: History): ReportDecision {
  const found = findOffence(facts, history);
  if (found === null)
    return {
      rule: "R8-nothing",
      why:
        facts.flags.length > 0
          ? "The model is not sure enough; nothing is done."
          : "The model found no problem; reports alone don't take anything down.",
      category: null,
      content: "keep",
      account: "none",
      outcome: "no_action",
    };
  if ("care" in found)
    return {
      rule: "R9-care",
      why: "Someone may be struggling; Revo doesn't punish that.",
      category: "self-harm",
      content: "keep",
      account: "none",
      outcome: "no_action",
    };
  if ("instructions" in found)
    return {
      rule: "R10-instructions",
      why: "Self-harm instructions: taken down so nobody follows them; the person gets help, not a strike.",
      category: "self-harm",
      content: REMOVABLE.has(facts.kind) ? "remove" : "keep",
      account: "none",
      outcome: REMOVABLE.has(facts.kind) ? "removed" : "no_action",
    };
  if (history.protected)
    return {
      rule: "R0-protected",
      why: `${found.why} The super admin's content is never taken down by the AI.`,
      category: found.category,
      content: "keep",
      account: "none",
      outcome: "no_action",
    };
  const { rule, account, days } = consequence(found, history);
  const content = REMOVABLE.has(facts.kind) ? "remove" : "keep";
  const outcome = account === "strike" && content === "remove" ? "removed" : OUTCOME[account];
  return { rule, why: found.why, category: found.category, content, account, days, outcome };
}

/** How the AI judged the content again: fine now, still a problem, or not something it can check. */
export type CauseCheck = "mistaken" | "confirmed" | "unknown";

export interface AppealDecision {
  accept: boolean;
  rule: string;
  why: string;
}

/** The appeal table: accept clear mistakes only. */
export function decideAppeal(input: { appealAbusive: boolean; cause: CauseCheck }): AppealDecision {
  if (input.appealAbusive)
    return { accept: false, rule: "A1-abusive", why: "The appeal itself breaks the rules." };
  if (input.cause === "mistaken")
    return {
      accept: true,
      rule: "A2-mistake",
      why: "Checked again with the current rules: the content that caused this is fine.",
    };
  if (input.cause === "confirmed")
    return {
      accept: false,
      rule: "A3-confirmed",
      why: "Checked again: the content that caused this still breaks the rules.",
    };
  return {
    accept: false,
    rule: "A4-cannot-check",
    why: "This was a photo or spam decision, which the AI can't judge again from text.",
  };
}

export const RULE_WINDOW_DAYS = WINDOW_DAYS;
