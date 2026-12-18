import { useNavigate } from "react-router";
import { useSession, useSignOut } from "../api/session";

export function Me() {
  const navigate = useNavigate();
  const { data: user } = useSession();
  const signOut = useSignOut();

  if (!user) return null;

  return (
    <>
      <header className="topbar">
        <h1 style={{ fontSize: 20 }}>Me</h1>
      </header>
      <section className="page__body">
        <div>
          <h2 style={{ fontSize: 28 }}>{user.displayName}</h2>
          <p style={{ color: "var(--muted)" }}>@{user.username}</p>
        </div>
        <p>
          Signed in as <strong>{user.email}</strong>
        </p>
        <button
          className="button button--block"
          type="button"
          disabled={signOut.isPending}
          onClick={() => signOut.mutate(undefined, { onSettled: () => navigate("/", { replace: true }) })}
        >
          Sign out
        </button>
      </section>
    </>
  );
}
