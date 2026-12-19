import type { ModerationResult } from "@revo/contracts";
import { WorkerEntrypoint } from "cloudflare:workers";
import { findPhotoProblem, findProblem, type CheckEnv } from "./check";
import { recordStrike, suspendedUntil } from "./standing";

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

  /** The end of the account's current suspension, or null. */
  suspendedUntil(me: string): Promise<string | null> {
    return suspendedUntil(this.env, me);
  }
}
