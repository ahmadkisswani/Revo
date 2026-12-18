import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router";
import { useSession } from "./api/session";
import { useI18n } from "./i18n";
import { AppShell } from "./layouts/AppShell";
import { AddCar } from "./pages/AddCar";
import { CarPage } from "./pages/CarPage";
import { Home } from "./pages/Home";
import { Me } from "./pages/Me";
import { Placeholder } from "./pages/Placeholder";
import { SignIn } from "./pages/SignIn";
import { SignUp } from "./pages/SignUp";
import { Welcome } from "./pages/Welcome";

function Loading() {
  const { t } = useI18n();
  return (
    <div className="app-frame" aria-busy="true">
      <span className="visually-hidden">{t("app.loading")}</span>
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
        <Route path="/post" element={<Placeholder title="tabs.post" text="post.text" />} />
        <Route path="/alerts" element={<Placeholder title="tabs.alerts" text="alerts.text" />} />
        <Route path="/me" element={<Me />} />
        <Route path="/garage/new" element={<AddCar />} />
        <Route path="/cars/:id" element={<CarPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
