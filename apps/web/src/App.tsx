import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router";
import { useSession } from "./api/session";
import { AppShell } from "./layouts/AppShell";
import { Home } from "./pages/Home";
import { Me } from "./pages/Me";
import { Placeholder } from "./pages/Placeholder";
import { SignIn } from "./pages/SignIn";
import { SignUp } from "./pages/SignUp";
import { Welcome } from "./pages/Welcome";

function Loading() {
  return (
    <div className="app-frame" aria-busy="true">
      <span className="visually-hidden">Loading</span>
    </div>
  );
}

/** Signed-out people see welcome and sign-in; signed-in people go straight to the app. */
function Gate({ need, children }: { need: "guest" | "user"; children: ReactNode }) {
  const { data: user, isPending } = useSession();
  if (isPending) return <Loading />;
  if (need === "user" && !user) return <Navigate to="/" replace />;
  if (need === "guest" && user) return <Navigate to="/home" replace />;
  return children;
}

export function App() {
  return (
    <Routes>
      <Route
        path="/"
        element={
          <Gate need="guest">
            <Welcome />
          </Gate>
        }
      />
      <Route
        path="/sign-up"
        element={
          <Gate need="guest">
            <SignUp />
          </Gate>
        }
      />
      <Route
        path="/sign-in"
        element={
          <Gate need="guest">
            <SignIn />
          </Gate>
        }
      />
      <Route
        element={
          <Gate need="user">
            <AppShell />
          </Gate>
        }
      >
        <Route path="/home" element={<Home />} />
        <Route
          path="/post"
          element={<Placeholder title="Post" text="Posting photos of your car arrives with the feed." />}
        />
        <Route
          path="/alerts"
          element={<Placeholder title="Alerts" text="Likes, replies and follows will show up here." />}
        />
        <Route path="/me" element={<Me />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
