import type { ModerationCategory, ModerationResult } from "@revo/contracts";
import { WorkerEntrypoint } from "cloudflare:workers";
import { findPhotoProblem, findProblem, type CheckEnv } from "./check";
import { recordStrike, suspendedUntil } from "./standing";
import * as reports from "./reports";
import { checkReports, saveCheck } from "./report-checks";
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

  // ---- Reports and appeals (ADR 0031): called by the API, which checks who may do what.
  report(input: Parameters<typeof reports.addReport>[1]) {
    return reports.addReport(this.env, input);
  }
  openReports() {
    return reports.openReports(this.env);
  }
  /** The AI reads open reports (ADR 0046); returns what to take down. */
  checkReports(limit: number) {
    return checkReports(this.env, limit);
  }
  /** After the API took something down for the AI: note it and give the owner a strike. */
  async aiRemoved(input: {
    kind: string;
    targetId: string;
    ownerId: string;
    category: ModerationCategory;
    snippet: string;
    flags: string[];
  }) {
    await saveCheck(this.env, input.kind, input.targetId, "removed", input.flags);
    await recordStrike(this.env, input.ownerId, input.category, `[reported] ${input.snippet}`);
  }
  closeReports(kind: string, targetId: string, status: "dismissed" | "removed", by: string) {
    return reports.closeReports(this.env, kind, targetId, status, by);
  }
  suspend(accountId: string, days: number) {
    return reports.suspend(this.env, accountId, days);
  }
  appeal(accountId: string, text: string) {
    return reports.addAppeal(this.env, accountId, text);
  }
  myAppeal(accountId: string) {
    return reports.myAppeal(this.env, accountId);
  }
  openAppeals() {
    return reports.openAppeals(this.env);
  }
  decideAppeal(id: string, accept: boolean, by: string) {
    return reports.decideAppeal(this.env, id, accept, by);
  }
}
