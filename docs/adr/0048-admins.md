# 0048. Admins: a super admin and the admins they add

Status: accepted

## Context

Only accounts listed in ADMIN_IDS (a Cloudflare setting) could open the admin area. The owner
wants to give the dashboard and reports to other people, by email, without giving them power
over him.

## Decision

- **Super admin:** the accounts in ADMIN_IDS. Set on Cloudflare only, so nobody can change it from
  inside the app. Only the super admin can add and remove admins (and run account purges).
- **Admin:** added by the super admin by email (the person must already have an account). New table
  `admins` in AUTH_DB (additive). Admins can open the dashboard and reports, decide reports, answer
  appeals and suspend normal people.
- **Protection:** nobody can suspend a super admin; only the super admin can suspend an admin;
  the super admin can't be added or removed as an admin; the AI never takes down the super admin's
  content (it stays flagged for review).
- The new admin gets a phone notification (kind `admin`, always on, like account notices) and an
  email. Removing an admin takes effect on their next request.
- API: `GET/POST /api/v1/admin/admins`, `DELETE /api/v1/admin/admins/:id` (super only, 403 for
  admins). The session tells the app `adminRole: "super" | "admin" | null`.
- Deleting an account also removes it from `admins`.

## Consequences

- One small indexed lookup per admin request.
