import type { ModerationResult } from "@revo/contracts";
import { WorkerEntrypoint } from "cloudflare:workers";
import { findPhotoProblem, findProblem, type CheckEnv } from "./check";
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
   * says what happened to the account: blocked only, warned, or suspended.
   */
  async check(me: string, texts: string[]): Promise<ModerationResult> {
    const category = await findProblem(this.env, texts);
    if (!category) return { ok: true };
    const { action, until } = await recordStrike(this.env, me, category, texts.join("\n"));
    return { ok: false, category, action, until };
  }

  /**
   * Checks photos before they are saved (nudity, child abuse, graphic violence). Same strikes
   * as text. Without OPENAI_API_KEY (local development) photos are not checked.
   */
  async checkPhotos(me: string, photos: { bytes: ArrayBuffer; type: string }[]): Promise<ModerationResult> {
    const category = await findPhotoProblem(this.env, photos);
    if (!category) return { ok: true };
    const { action, until } = await recordStrike(this.env, me, category, `[photo, ${photos.length} sent]`);
    return { ok: false, category, action, until };
  }

  /**
   * Checks a voice note (ADR 0035): what was said is turned into text, then the same text rules
   * apply. A problem is a strike like any other; the strike keeps the words, not the audio.
   */
  async checkVoice(me: string, audio: ArrayBuffer): Promise<ModerationResult> {
    const said = await transcribe(this.env, audio);
    if (!said) return { ok: true };
    const category = await findProblem(this.env, [said]);
    if (!category) return { ok: true };
    const { action, until } = await recordStrike(this.env, me, category, `[voice] ${said}`);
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
  planReport(kind: string, targetId: string, owner: OwnerFacts) {
    return planReport(this.env, kind, targetId, owner);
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
  decisionLog(limit?: number) {
    return reports.decisionLog(this.env, limit);
  }
  /** The super admin reverses a decision (emergency undo). */
  undoDecision(id: string, by: string) {
    return reports.undoDecision(this.env, id, by);
  }
  // ---- The super admin's emergency actions (ADR 0067); every one is written in the log.
  closeReports(kind: string, targetId: string, status: "dismissed" | "removed", by: string) {
    return reports.closeReports(this.env, kind, targetId, status, by);
  }
  suspend(accountId: string, days: number, by?: string) {
    return reports.suspend(this.env, accountId, days, by);
  }
  appeal(accountId: string, text: string) {
    return reports.addAppeal(this.env, accountId, text);
  }
  myAppeal(accountId: string) {
    return reports.myAppeal(this.env, accountId);
  }
  decideAppeal(id: string, accept: boolean, by: string) {
    return reports.decideAppeal(this.env, id, accept, by);
  }
}
