import type { ModerationCategory, ModerationPlace, ModerationResult } from "@revo/contracts";
import { WorkerEntrypoint } from "cloudflare:workers";
import { findPhotoProblem, findProblem, type CheckEnv } from "./check";
import type { Problem } from "./openai";
import { recordStrike, suspendedUntil } from "./standing";
import * as reports from "./reports";
import { applyReport, planReport, reportsToDecide, type OwnerFacts, type ReportPlan } from "./report-checks";
import { answerAppeals } from "./appeals";
import { transcribe } from "./voice";

export type Env = CheckEnv;

/**
 * The moderation service's whole interface, called over a service binding (ADR 0016).
 * The caller has already checked who is asking; `me` is that person's account id.
 */
export default class ModerationService extends WorkerEntrypoint<Env> {
  /** No public address: anything reaching this by HTTP gets a 404. */
  override fetch(): Response {
    return new Response(null, { status: 404 });
  }

  /**
   * Checks text before it is published. A problem is recorded as a strike, and the answer
   * says what happened to the account: blocked only, warned, or suspended. `place` is kept on
   * the strike (ADR 0066).
   */
  async check(me: string, texts: string[], place?: ModerationPlace): Promise<ModerationResult> {
    return this.judge(me, await findProblem(this.env, texts), texts.join("\n"), place);
  }

  /**
   * Checks photos before they are saved (nudity, child abuse, graphic violence). Same strikes
   * as text. Without OPENAI_API_KEY (local development) photos are not checked.
   */
  async checkPhotos(
    me: string,
    photos: { bytes: ArrayBuffer; type: string }[],
    place?: ModerationPlace,
  ): Promise<ModerationResult> {
    const category = await findPhotoProblem(this.env, photos);
    if (!category) return { ok: true };
    const excerpt = `[photo, ${photos.length} sent]`;
    const { action, until } = await recordStrike(this.env, me, category, excerpt, place);
    return { ok: false, category, action, until };
  }

  /**
   * Checks a voice note (ADR 0035): what was said is turned into text, then the same text rules
   * apply. A problem is a strike like any other; the strike keeps the words, not the audio.
   */
  async checkVoice(me: string, audio: ArrayBuffer, place?: ModerationPlace): Promise<ModerationResult> {
    const said = await transcribe(this.env, audio);
    if (!said) return { ok: true };
    return this.judge(me, await findProblem(this.env, [said]), `[voice] ${said}`, place);
  }

  /**
   * Turns a problem into the answer, with its strike (ADR 0066). Self-harm instructions are
   * blocked with no strike: the writer may be at risk, and the app answers with help instead.
   */
  private async judge(
    me: string,
    problem: Problem | null,
    excerpt: string,
    place?: ModerationPlace,
  ): Promise<ModerationResult> {
    if (!problem) return { ok: true };
    const { category, strike } = problem;
    if (strike === "none") return { ok: false, category, action: "blocked", until: null };
    const { action, until } = await recordStrike(this.env, me, category, excerpt, place, strike);
    return { ok: false, category, action, until };
  }

  /** The end of the account's current suspension, or null. */
  suspendedUntil(me: string): Promise<string | null> {
    return suspendedUntil(this.env, me);
  }

  // ---- Reports and appeals (ADR 0031, 0067): called by the API, which checks who may do what.
  report(input: Parameters<typeof reports.addReport>[1]) {
    return reports.addReport(this.env, input);
  }
  /** Reported things waiting for the AI's decision. */
  reportsToDecide(limit: number) {
    return reportsToDecide(this.env, limit);
  }
  /** The AI decides one reported thing (ADR 0067); writes nothing. Null: wait for the next run. */
  planReport(kind: string, targetId: string, owner: OwnerFacts, untrusted: string[]) {
    return planReport(this.env, kind, targetId, owner, untrusted);
  }
  /** Writes the decision after the API took the content down (when the plan says so). */
  applyReport(plan: ReportPlan) {
    return applyReport(this.env, plan);
  }
  /** The AI answers open appeals (only this account's, when given). */
  answerAppeals(limit: number, deadline?: number, accountId?: string) {
    return answerAppeals(this.env, limit, deadline, accountId);
  }
  /** The AI's decisions, newest first, and what still waits. */
  decisionLog(limit?: number, timeZone?: string) {
    return reports.decisionLog(this.env, limit, timeZone);
  }
  /** Can this decision be reversed, and what would come back (writes nothing). */
  undoCheck(id: string) {
    return reports.undoCheck(this.env, id);
  }
  /** The super admin reverses a decision (emergency undo), after the API brought content back. */
  undoDecision(id: string, by: string, restored: boolean) {
    return reports.undoDecision(this.env, id, by, restored);
  }
  /** Appeals a person must answer (the super admin). */
  humanAppeals() {
    return reports.humanAppeals(this.env);
  }
  /** Someone's own decisions and standing (ADR 0067). */
  standing(accountId: string) {
    return reports.standing(this.env, accountId);
  }
  // ---- The super admin's emergency actions (ADR 0067); every one is written in the log.
  closeReports(kind: string, targetId: string, status: "dismissed" | "removed", by: string) {
    return reports.closeReports(this.env, kind, targetId, status, by);
  }
  suspend(accountId: string, days: number, by?: string) {
    return reports.suspend(this.env, accountId, days, by);
  }
  appeal(accountId: string, text: string, decisionId?: string | null) {
    return reports.addAppeal(this.env, accountId, text, decisionId ?? null);
  }
  myAppeal(accountId: string) {
    return reports.myAppeal(this.env, accountId);
  }
  decideAppeal(id: string, accept: boolean, by: string) {
    return reports.decideAppeal(this.env, id, accept, by);
  }

  /**
   * Checks text from someone who has no account yet (the name typed at sign-up, ADR 0066):
   * the same rules, but there is nobody to give a strike to, so it only says what is wrong.
   */
  async checkOnly(texts: string[]): Promise<ModerationCategory | null> {
    return (await findProblem(this.env, texts))?.category ?? null;
  }
}
