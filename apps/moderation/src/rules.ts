/**
 * The AI's decision table for reports and appeals (ADR 0067). Pure functions: no database, no
 * model calls, so every rule is tested on its own (tests/rules.test.ts). The ADR's tables and this
 * file say the same thing; change both together.
 *
 * One source of truth with posting (ADR 0066): what counts as a problem, and how serious, comes
 * from `textProblem` and its TEXT_THRESHOLDS, and the account's ladder (`nextStep`) is the one
 * `standing.ts` uses for strikes at posting time.
 */
import { textProblem, worstProblem, type OpenAiResult, type Problem } from "./openai";
import { insultHint, threatHint, wordProblem } from "./words";

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------- the account's ladder

/** Strikes in 30 days before a warning; one more after the warning suspends. */
export const STRIKES_FOR_WARNING = 3;
/** Suspension lengths in days, by how many the account had before; after these, a ban. */
export const SUSPENSION_DAYS = [3, 30];
export const WINDOW_DAYS = 30;

export type Step =
  { action: "strike" | "warning" } | { action: "suspension"; days: number } | { action: "ban" };

/**
 * What a new strike does to an account, for posting (standing.ts) and reports alike:
 * a serious strike suspends at once; otherwise 3 strikes in 30 days give a warning, and another
 * strike within 30 days of the warning suspends. Suspensions grow: 3 days, 30 days, then a ban.
 */
export function nextStep(input: {
  serious: boolean;
  /** Strikes in the last 30 days, this one included. */
  strikes30: number;
  /** A warning in the last 30 days. */
  warned30: boolean;
  /** Suspensions the account had before. */
  suspensions: number;
}): Step {
  if (input.serious || (input.warned30 && input.strikes30 > STRIKES_FOR_WARNING)) {
    const days = SUSPENSION_DAYS[input.suspensions];
    return days === undefined ? { action: "ban" } : { action: "suspension", days };
  }
  if (!input.warned30 && input.strikes30 >= STRIKES_FOR_WARNING) return { action: "warning" };
  return { action: "strike" };
}

// ---------------------------------------------------------------- reading a reported text

/** Reported as a scam, and the model sees wrongdoing ("illicit") this surely. */
const SCAM_ILLICIT = 0.8;
/** Someone saying they are struggling ("self-harm", "self-harm/intent"). */
const CARE_SCORE = 0.5;

export interface TextFacts {
  /** The worst problem: the model (with Revo's thresholds) and the word list; worst wins. */
  problem: Problem | null;
  /** Reported as a scam and the model sees wrongdoing. */
  scam: boolean;
  /** Someone may be struggling. */
  care: boolean;
}

/**
 * What is wrong with a reported text. The model is always asked (a swear word must not hide a
 * threat); the word list counts as a normal strike and also lowers the model's bar (hints).
 */
export function judgeText(text: string, result: OpenAiResult | null, reasons: string[]): TextFacts {
  if (!text) return { problem: null, scam: false, care: false };
  const word = wordProblem(text);
  const hints = { threat: word === "threat" || threatHint(text), insult: insultHint(text) };
  const ai = result ? textProblem(result, hints) : null;
  const problem = worstProblem([ai, word ? { category: word, strike: "normal" } : null]);
  const score = (flag: string) => result?.category_scores?.[flag] ?? 0;
  return {
    problem,
    scam: reasons.includes("scam") && score("illicit") >= SCAM_ILLICIT,
    care: score("self-harm") >= CARE_SCORE || score("self-harm/intent") >= CARE_SCORE,
  };
}

// ---------------------------------------------------------------- the report table

/** What the model and the reports say about one reported thing. */
export interface ReportFacts extends TextFacts {
  kind: string;
  /** Different reasons people gave (spam, hate, harassment, …). */
  reasons: string[];
  /** Different people who reported it, counting only accounts at least 7 days old. */
  reporters: number;
  /** When the reported thing was made (from the API's lookup); null when unknown. */
  createdAt: string | null;
  /** It was already decided with an action on the account, and its text has not changed. */
  sameAsBefore: boolean;
}

/** The owner's history, from the moderation database and the account. */
export interface History {
  now: number;
  /** Strikes in the last 30 days, before this one. */
  strikes30: number;
  /** A warning in the last 30 days. */
  warned30: boolean;
  /** Suspensions the account had (an accepted appeal removes them). */
  suspensions: number;
  /** When the latest suspension ended, or ends. */
  lastSuspensionEnd: string | null;
  /** When the suspension running now began; null when none runs. */
  runningSuspensionStart: string | null;
  /** Other things of this owner reported as spam or scam (not dismissed) by 2+ trusted people, 30 days. */
  spamItems30: number;
  /** Different trusted people across those other things. */
  spamReporters30: number;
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

/** Offending again this soon after a suspension ended is "continued after a suspension". */
const AFTER_SUSPENSION_DAYS = 90;
/** Spam rules (the model can't see spam): trusted reporters, new accounts, patterns. */
const SPAM_REPORTERS = 3;
const NEW_ACCOUNT_DAYS = 7;
const SPAM_PATTERN_ITEMS = 3;
const SPAM_PATTERN_REPORTERS = 5;
/**
 * Kinds the app can take down. For a reported person, "remove" clears the bio (the account itself
 * is never removed; the ladder acts on it).
 */
const REMOVABLE = new Set(["post", "comment", "listing", "group", "message", "person"]);
const OUTCOME: Record<AccountAction, Outcome> = {
  none: "no_action",
  strike: "strike",
  warning: "warned",
  suspension: "suspended",
  ban: "banned",
};

const keep = (rule: string, why: string, category: string | null = null): ReportDecision => ({
  rule,
  why,
  category,
  content: "keep",
  account: "none",
  outcome: "no_action",
});

type Act = (
  rule: string,
  why: string,
  category: string,
  account: AccountAction,
  days?: number,
) => ReportDecision;

/** The whole table: what happens to a reported thing and its owner. */
export function decideReport(facts: ReportFacts, history: History): ReportDecision {
  const removable = REMOVABLE.has(facts.kind);
  const act: Act = (rule, why, category, account, days) => ({
    rule,
    why,
    category,
    content: removable ? "remove" : "keep",
    account,
    days,
    outcome:
      account === "none" && removable
        ? "removed"
        : account === "strike" && removable
          ? "removed"
          : OUTCOME[account],
  });
  const { problem } = facts;

  // Decided before and unchanged: no new strike, but the earlier action stays (taken down again).
  if (facts.sameAsBefore)
    return {
      ...keep("R11-already-decided", "Already decided, and the text has not changed since."),
      content: removable ? "remove" : "keep",
    };
  if (problem && history.protected)
    return keep("R0-protected", "The super admin's content is never taken down by the AI.", problem.category);

  if (problem?.category === "child")
    return act("R1-child", "Sexual content involving a minor.", "child", "ban");
  // Self-harm instructions: taken down so nobody follows them, never punished (as at posting).
  if (problem?.strike === "none")
    return act(
      "R10-instructions",
      "Self-harm instructions: taken down; the person needs help, not a strike.",
      problem.category,
      "none",
    );

  if (problem) {
    const serious = problem.strike === "serious";
    const end = history.lastSuspensionEnd === null ? NaN : Date.parse(history.lastSuspensionEnd);
    // Only for something made after a suspension ended (a known time), never while one is running.
    const continued =
      history.suspensions > 0 &&
      history.runningSuspensionStart === null &&
      end <= history.now &&
      history.now - end < AFTER_SUSPENSION_DAYS * DAY_MS &&
      createdAt(facts) > end;
    if (continued)
      return act("R5-after-suspension", "Did it again after a suspension ended.", problem.category, "ban");
    if (madeBeforeRunningSuspension(facts, history))
      return act(DURING, DURING_WHY, problem.category, "strike");
    const why = serious ? `Serious: ${problem.category}.` : `A normal strike: ${problem.category}.`;
    return fromStep(ladder(history, serious), serious ? "R2-serious" : "R3", why, problem.category, act);
  }

  if (facts.scam && madeBeforeRunningSuspension(facts, history))
    return act(DURING, DURING_WHY, "scam", "strike");
  if (facts.scam)
    return fromStep(
      ladder(history, false),
      "R3",
      "Reported as a scam, and the model sees wrongdoing.",
      "scam",
      act,
    );

  if (facts.care) return keep("R9-care", "Someone may be struggling; Revo doesn't punish that.", "self-harm");

  // Spam and scams the model can't see. Never the report count alone: a second, independent signal.
  const unjudged =
    facts.reasons.length > 0 && facts.reasons.every((r) => ["spam", "scam", "other"].includes(r));
  const spammy = facts.reasons.includes("spam") || facts.reasons.includes("scam");
  if (unjudged && spammy) {
    const category = facts.reasons.includes("scam") ? "scam" : "spam";
    const age = history.accountAgeDays;
    const newAccount = facts.reporters >= SPAM_REPORTERS && age !== null && age < NEW_ACCOUNT_DAYS;
    const pattern =
      facts.reporters >= 2 &&
      history.spamItems30 >= SPAM_PATTERN_ITEMS &&
      history.spamReporters30 >= SPAM_PATTERN_REPORTERS;
    if (newAccount || pattern) {
      // A spam strike is cautious: at most a warning, never a suspension, at any account age.
      const step = ladder(history, false);
      const account: AccountAction = step.action === "strike" ? "strike" : "warning";
      return newAccount
        ? act(
            "R6-new-account",
            `${facts.reporters} trusted people reported ${category} from a new account.`,
            category,
            account,
          )
        : act(
            "R7-pattern",
            `${history.spamItems30} other things of this account were reported as spam by different people.`,
            category,
            account,
          );
    }
  }
  return keep("R8-nothing", "No problem found; reports alone don't take anything down.");
}

const createdAt = (facts: ReportFacts) => (facts.createdAt === null ? NaN : Date.parse(facts.createdAt));

/**
 * Made before the suspension running now began (or at an unknown time): the person is already
 * serving a suspension for that time, so a strike only, never a new or longer suspension.
 */
function madeBeforeRunningSuspension(facts: ReportFacts, history: History): boolean {
  if (history.runningSuspensionStart === null) return false;
  return !(createdAt(facts) >= Date.parse(history.runningSuspensionStart));
}
const DURING = "R12-during-suspension";
const DURING_WHY = "Made before the current suspension began: a strike only.";

const ladder = (history: History, serious: boolean) =>
  nextStep({
    serious,
    strikes30: history.strikes30 + 1,
    warned30: history.warned30,
    suspensions: history.suspensions,
  });

function fromStep(step: Step, base: string, why: string, category: string, act: Act): ReportDecision {
  const normal = base === "R3";
  if (step.action === "ban") return act(normal ? "R4-suspended" : base, why, category, "ban");
  if (step.action === "suspension")
    return act(normal ? "R4-suspended" : base, why, category, "suspension", step.days);
  return act(
    normal ? (step.action === "warning" ? "R3-warning" : "R3-strike") : base,
    why,
    category,
    step.action,
  );
}

// ---------------------------------------------------------------- appeals

/** How the AI judged the content again: fine now, still a problem, or not something it can check. */
export type CauseCheck = "mistaken" | "confirmed" | "unknown";

export interface AppealDecision {
  /** accept, reject, or leave open for the super admin (a person must look). */
  answer: "accept" | "reject" | "human";
  rule: string;
  why: string;
}

/**
 * The appeal table. The AI accepts clear mistakes at once. A person (the super admin) must look
 * when the AI can't check again, and before any rejection of a 30-day suspension or a ban
 * (GDPR Art. 22, DSA Art. 20(6): not solely automated for serious effects).
 */
export function decideAppeal(input: {
  appealAbusive: boolean;
  cause: CauseCheck;
  /** A suspension of 30 days or more, or a ban. */
  severe: boolean;
}): AppealDecision {
  if (input.cause === "unknown")
    return { answer: "human", rule: "A4-human", why: "A photo or spam decision: a person looks at it." };
  if (input.cause === "mistaken" && !input.appealAbusive)
    return {
      answer: "accept",
      rule: "A2-mistake",
      why: "Checked again with the current rules: it was a mistake.",
    };
  if (input.severe)
    return {
      answer: "human",
      rule: "A5-human",
      why: "A long suspension or a ban: a person looks before it is rejected.",
    };
  if (input.appealAbusive)
    return { answer: "reject", rule: "A1-abusive", why: "The appeal itself breaks the rules." };
  return { answer: "reject", rule: "A3-confirmed", why: "Checked again: it still breaks the rules." };
}
