import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api, ApiRequestError } from "../api/client";
import { useSession } from "../api/session";
import { Avatar } from "../components/Avatar";
import { useI18n } from "../i18n";

interface AdminEntry {
  id: string;
  email: string;
  name: string;
  addedAt: string;
}
const KEY = ["admin", "admins"] as const;

/**
 * Super admin only (ADR 0048): add admins by email, remove them. Admins can open the dashboard
 * and reports, but can't manage admins or act on the super admin.
 */
export function AdminTeam() {
  const { t, language } = useI18n();
  const { data: me } = useSession();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [removing, setRemoving] = useState<AdminEntry | null>(null);
  const list = useQuery({
    queryKey: KEY,
    queryFn: () => api<{ admins: AdminEntry[] }>("GET", "/admin/admins").then((r) => r.admins),
    enabled: me?.adminRole === "super",
  });
  const add = useMutation({
    mutationFn: (value: string) => api<AdminEntry>("POST", "/admin/admins", { email: value }),
    onSuccess: () => {
      setEmail("");
      void queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api<void>("DELETE", `/admin/admins/${id}`),
    onSuccess: () => {
      setRemoving(null);
      void queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
  const status = add.error instanceof ApiRequestError ? add.error.status : add.isError ? 0 : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (email.trim()) add.mutate(email.trim());
  };

  return (
    <>
      <header className="topbar">
        <Link to="/admin" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">{t("admins.title")}</h1>
        <span aria-hidden="true" />
      </header>
      <section className="page__body admin">
        {me && me.adminRole !== "super" ? (
          <p className="notice">{t("admins.superOnly")}</p>
        ) : (
          <>
            <section className="admin__card">
              <h2>{t("admins.add")}</h2>
              <p className="field__hint">{t("admins.addHint")}</p>
              <form className="admins__form" onSubmit={submit}>
                <input
                  className="field__input"
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  placeholder={t("admins.email")}
                  aria-label={t("admins.email")}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
                <button
                  type="submit"
                  className="button button--primary"
                  disabled={add.isPending || !email.trim()}
                >
                  {t("admins.addButton")}
                </button>
              </form>
              {status !== null && (
                <p className="field__error" role="alert">
                  {t(
                    status === 404 ? "admins.noAccount" : status === 409 ? "admins.already" : "error.generic",
                  )}
                </p>
              )}
              {add.isSuccess && (
                <p className="admins__ok" role="status">
                  {t("admins.added").replace("{name}", add.data.name)}
                </p>
              )}
            </section>

            <section className="admin__card">
              <h2>{t("admins.list")}</h2>
              <ul className="admins__list">
                <li>
                  <Avatar id={me?.id} name={me?.displayName} size="small" />
                  <span className="admins__who">
                    <strong dir="auto">{me?.displayName}</strong>
                    <span>
                      <bdi>{me?.email}</bdi>
                    </span>
                  </span>
                  <span className="role-tag">{t("admins.roleSuper")}</span>
                </li>
                {(list.data ?? []).map((a) => (
                  <li key={a.id}>
                    <Avatar id={a.id} name={a.name} size="small" />
                    <span className="admins__who">
                      <Link to={`/people/${a.id}`} dir="auto">
                        <strong>{a.name}</strong>
                      </Link>
                      <span>
                        <bdi>{a.email}</bdi> · {new Date(a.addedAt).toLocaleDateString(language)}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="button button--outline button--small"
                      onClick={() => setRemoving(a)}
                    >
                      {t("admins.remove")}
                    </button>
                  </li>
                ))}
              </ul>
              {list.isSuccess && list.data.length === 0 && <p className="field__hint">{t("admins.none")}</p>}
              <p className="field__hint">{t("admins.rules")}</p>
            </section>
          </>
        )}
      </section>

      {removing && (
        <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="admins-remove-title">
          <button
            type="button"
            className="sheet__backdrop"
            aria-hidden="true"
            tabIndex={-1}
            onClick={() => setRemoving(null)}
          />
          <div className="sheet__panel">
            <h2 id="admins-remove-title" className="sheet__title">
              {t("admins.removeAsk").replace("{name}", removing.name)}
            </h2>
            <p>{t("admins.removeHint")}</p>
            <button
              type="button"
              className="button button--signal button--block"
              disabled={remove.isPending}
              onClick={() => remove.mutate(removing.id)}
            >
              {t("admins.remove")}
            </button>
            <button type="button" className="button button--block" onClick={() => setRemoving(null)}>
              {t("app.cancel")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
