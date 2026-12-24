import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env";
import { ApiError } from "../lib/errors";
import { adminRole } from "../modules/admin/roles";
import { callerOf } from "./session";

/** Admins only (ADR 0025, 0048). Sets the caller's admin role for the handlers after it. */
export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const caller = callerOf(c);
  // Not "forbidden": people who aren't admins shouldn't learn the admin area exists.
  const role = await adminRole(c.env, { id: caller.accountId, email: caller.email });
  if (!role) throw ApiError.notFound();
  c.set("adminRole", role);
  await next();
};

/** Only the super admin (ADR 0048). Admins see this exists, so here it is "forbidden". */
export const requireSuper: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get("adminRole") !== "super") throw ApiError.forbidden("admin.superOnly");
  await next();
};
