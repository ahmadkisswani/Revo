import type { AdminRole } from "@revo/contracts";
import type { Env } from "../../env";
import { ApiError } from "../../lib/errors";
import { sendMail } from "../../lib/mail";

/**
 * Two levels (ADR 0048):
 * - super: the accounts in ADMIN_IDS (set on Cloudflare, not in the app). Can add and remove
 *   admins. Nobody can remove, suspend or change a super admin from inside the app.
 * - admin: added by the super admin, by email. Dashboard, reports, appeals, suspensions of
 *   normal people.
 */
export function isSuperAdmin(env: Pick<Env, "ADMIN_IDS">, account: { id: string; email: string }): boolean {
  const allowed = (env.ADMIN_IDS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(account.id.toLowerCase()) || allowed.includes(account.email.toLowerCase());
}

export async function adminRole(env: Env, account: { id: string; email: string }): Promise<AdminRole | null> {
  if (isSuperAdmin(env, account)) return "super";
  const row = await env.AUTH_DB.prepare("SELECT 1 AS x FROM admins WHERE account_id = ?")
    .bind(account.id)
    .first();
  return row ? "admin" : null;
}

/** Super admin, or an admin, by account id only (for checks on who is being acted on). */
async function roleOfId(env: Env, id: string): Promise<AdminRole | null> {
  const row = await env.AUTH_DB.prepare("SELECT email FROM accounts WHERE id = ?")
    .bind(id)
    .first<{ email: string }>();
  return row ? adminRole(env, { id, email: row.email }) : null;
}

/** Only the super admin may act on another admin; nobody acts on a super admin. */
export async function assertMayActOn(env: Env, actorRole: AdminRole, targetId: string) {
  const target = await roleOfId(env, targetId);
  if (target === "super" || (target === "admin" && actorRole !== "super")) {
    throw ApiError.forbidden("admin.protected");
  }
}

export interface AdminEntry {
  id: string;
  email: string;
  name: string;
  addedAt: string;
}

export async function listAdmins(env: Env): Promise<AdminEntry[]> {
  const { results } = await env.AUTH_DB.prepare(
    `SELECT a.id, a.email, a.display_name, d.created_at FROM admins d JOIN accounts a ON a.id = d.account_id
      ORDER BY d.created_at`,
  ).all<{ id: string; email: string; display_name: string; created_at: string }>();
  return results.map((r) => ({ id: r.id, email: r.email, name: r.display_name, addedAt: r.created_at }));
}

/** Makes the account with this email an admin and tells them (push and email). */
export async function addAdmin(env: Env, by: string, email: string, notify: (id: string) => Promise<void>) {
  const account = await env.AUTH_DB.prepare(
    "SELECT id, email, display_name FROM accounts WHERE email = ? COLLATE NOCASE",
  )
    .bind(email.trim())
    .first<{ id: string; email: string; display_name: string }>();
  if (!account) throw ApiError.notFound("admin.noAccount");
  if (isSuperAdmin(env, account)) throw ApiError.conflict("admin.already");
  const added = await env.AUTH_DB.prepare(
    "INSERT INTO admins (account_id, added_by, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
  )
    .bind(account.id, by, new Date().toISOString())
    .run();
  if (!added.meta.changes) throw ApiError.conflict("admin.already");
  await Promise.allSettled([
    notify(account.id),
    sendMail(env, {
      to: account.email,
      subject: "You're now an admin on Revo",
      text: `Hi ${account.display_name},\n\nYou were made an admin on Revo. You can now open the admin dashboard and the reports from Settings.\n\nRevo`,
      html: `<p>Hi ${escapeHtml(account.display_name)},</p><p>You were made an admin on Revo. You can now open the admin dashboard and the reports from <b>Settings</b>.</p><p>Revo</p>`,
    }),
  ]);
  return { id: account.id, email: account.email, name: account.display_name };
}

export async function removeAdmin(env: Env, id: string) {
  const removed = await env.AUTH_DB.prepare("DELETE FROM admins WHERE account_id = ?").bind(id).run();
  if (!removed.meta.changes) throw ApiError.notFound();
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
