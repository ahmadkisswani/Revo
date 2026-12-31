import { Suspense, lazy, useEffect, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation, useParams } from "react-router";
import { clearReturn, peekReturn, rememberReturn } from "./lib/return-to";
import { useSession } from "./api/session";
import { useI18n } from "./i18n";
import { useDarkOutsideApp } from "./lib/theme";
import { AppShell } from "./layouts/AppShell";
import { Home } from "./pages/Home";
import { SignIn } from "./pages/SignIn";
import { Welcome } from "./pages/Welcome";

/**
 * The first screens (welcome, sign-in, the feed) are in the main file; every other page loads the
 * first time it is opened, so phones download less before anything shows.
 */
const SignUp = lazy(() => import("./pages/SignUp").then((m) => ({ default: m.SignUp })));
const Saved = lazy(() => import("./pages/Saved").then((m) => ({ default: m.Saved })));
const TagPage = lazy(() => import("./pages/TagPage").then((m) => ({ default: m.TagPage })));
const AddCar = lazy(() => import("./pages/AddCar").then((m) => ({ default: m.AddCar })));
const CarPage = lazy(() => import("./pages/CarPage").then((m) => ({ default: m.CarPage })));
const Garage = lazy(() => import("./pages/Garage").then((m) => ({ default: m.Garage })));
const NewPost = lazy(() => import("./pages/NewPost").then((m) => ({ default: m.NewPost })));
const PostPage = lazy(() => import("./pages/PostPage").then((m) => ({ default: m.PostPage })));
const EditPost = lazy(() => import("./pages/EditPost").then((m) => ({ default: m.EditPost })));
const ProfilePage = lazy(() => import("./pages/ProfilePage").then((m) => ({ default: m.ProfilePage })));
const FollowsPage = lazy(() => import("./pages/FollowsPage").then((m) => ({ default: m.FollowsPage })));
const Alerts = lazy(() => import("./pages/Alerts").then((m) => ({ default: m.Alerts })));
const Me = lazy(() => import("./pages/Me").then((m) => ({ default: m.Me })));
const Inbox = lazy(() => import("./pages/Inbox").then((m) => ({ default: m.Inbox })));
const ListingPage = lazy(() => import("./pages/ListingPage").then((m) => ({ default: m.ListingPage })));
const Market = lazy(() => import("./pages/Market").then((m) => ({ default: m.Market })));
const NewListing = lazy(() => import("./pages/NewListing").then((m) => ({ default: m.NewListing })));
const VerifyEmail = lazy(() => import("./pages/VerifyEmail").then((m) => ({ default: m.VerifyEmail })));
const ForgotPassword = lazy(() =>
  import("./pages/ForgotPassword").then((m) => ({ default: m.ForgotPassword })),
);
const Search = lazy(() => import("./pages/Search").then((m) => ({ default: m.Search })));
const AdminTeam = lazy(() => import("./pages/AdminTeam").then((m) => ({ default: m.AdminTeam })));
const AdminReports = lazy(() => import("./pages/AdminReports").then((m) => ({ default: m.AdminReports })));
const Admin = lazy(() => import("./pages/Admin").then((m) => ({ default: m.Admin })));
const ChatPage = lazy(() => import("./pages/ChatPage").then((m) => ({ default: m.ChatPage })));
const Questions = lazy(() => import("./pages/Questions").then((m) => ({ default: m.Questions })));
const Groups = lazy(() => import("./pages/Groups").then((m) => ({ default: m.Groups })));
const GroupPage = lazy(() => import("./pages/GroupPage").then((m) => ({ default: m.GroupPage })));
const GroupForm = lazy(() => import("./pages/GroupForm").then((m) => ({ default: m.GroupForm })));
const Settings = lazy(() => import("./pages/Settings").then((m) => ({ default: m.Settings })));
const Thread = lazy(() => import("./pages/Thread").then((m) => ({ default: m.Thread })));
const Legal = lazy(() => import("./pages/Legal").then((m) => ({ default: m.Legal })));
const PublicPage = lazy(() => import("./pages/PublicPage").then((m) => ({ default: m.PublicPage })));

function Loading() {
  const { t } = useI18n();
  return (
    <div className="app-frame" aria-busy="true">
      <span className="visually-hidden">{t("app.loading")}</span>
    </div>
  );
}

/**
 * Signed-out people see welcome and sign-in; signed-in people go straight to the app.
 * A new account confirms its email first ("unconfirmed" is the code screen).
 * Shared links (ADR 0073): a signed-out visitor on a post, listing or profile address sees it
 * read-only (`visitor`). A "next" address on sign-in or sign-up is remembered, and once signed in
 * (and confirmed) the person goes back there. Only Revo's shared-page addresses are accepted.
 */
function Gate({
  need,
  visitor,
  children,
}: {
  need: "guest" | "user" | "unconfirmed";
  visitor?: ReactNode;
  children: ReactNode;
}) {
  const { data: user, isPending } = useSession();
  // Landing, sign-in and the code screen are dark, even after a redirect from an app link.
  useDarkOutsideApp(need !== "user");
  const { pathname, search } = useLocation();
  const next = need === "guest" ? new URLSearchParams(search).get("next") : null;
  useEffect(() => rememberReturn(next), [next]);
  const waiting = peekReturn();
  const arrived = need === "user" && !!user?.emailVerified && waiting === pathname;
  useEffect(() => {
    if (arrived) clearReturn();
  }, [arrived]);
  if (isPending) return <Loading />;
  if (need === "guest") return user ? <Navigate to={waiting ?? "/home"} replace /> : children;
  if (!user)
    return visitor ? <Suspense fallback={<Loading />}>{visitor}</Suspense> : <Navigate to="/" replace />;
  if (need === "user" && !user.emailVerified) return <Navigate to="/verify-email" replace />;
  if (need === "unconfirmed" && user.emailVerified) return <Navigate to="/home" replace />;
  if (need === "user" && waiting && !arrived) return <Navigate to={waiting} replace />;
  return <Suspense fallback={<Loading />}>{children}</Suspense>;
}

/** /listings/:id is another address for a Market listing (/market/:id). */
function ListingAddress() {
  const { id = "" } = useParams();
  return <Navigate to={`/market/${encodeURIComponent(id)}`} replace />;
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
            <Suspense fallback={<Loading />}>
              <SignUp />
            </Suspense>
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
        path="/forgot-password"
        element={
          <Gate need="guest">
            <Suspense fallback={<Loading />}>
              <ForgotPassword />
            </Suspense>
          </Gate>
        }
      />
      {/* Privacy, Terms and Help: open to everyone, signed in or not. */}
      {(["privacy", "terms", "help"] as const).map((kind) => (
        <Route
          key={kind}
          path={`/${kind}`}
          element={
            <Suspense fallback={<Loading />}>
              <Legal kind={kind} />
            </Suspense>
          }
        />
      ))}
      <Route
        path="/verify-email"
        element={
          <Gate need="unconfirmed">
            <VerifyEmail />
          </Gate>
        }
      />
      <Route
        element={
          <Gate need="user" visitor={<PublicPage />}>
            <AppShell />
          </Gate>
        }
      >
        <Route path="/home" element={<Home />} />
        <Route path="/search" element={<Search />} />
        <Route path="/tags/:tag" element={<TagPage />} />
        <Route path="/market" element={<Market />} />
        <Route path="/market/new" element={<NewListing />} />
        <Route path="/market/:id" element={<ListingPage />} />
        <Route path="/listings/:id" element={<ListingAddress />} />
        <Route path="/alerts" element={<Alerts />} />
        <Route path="/inbox" element={<Inbox />} />
        <Route path="/inbox/:id" element={<Thread />} />
        <Route path="/chats/:id" element={<ChatPage />} />
        <Route path="/me" element={<Me />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/admin/reports" element={<AdminReports />} />
        <Route path="/admin/admins" element={<AdminTeam />} />
        <Route path="/questions" element={<Questions />} />
        <Route path="/groups" element={<Groups />} />
        <Route path="/groups/new" element={<GroupForm />} />
        <Route path="/groups/:id" element={<GroupPage />} />
        <Route path="/groups/:id/edit" element={<GroupForm />} />
        <Route path="/settings/:part" element={<Settings />} />
        <Route path="/garage" element={<Garage />} />
        <Route path="/saved" element={<Saved />} />
        <Route path="/garage/new" element={<AddCar />} />
        <Route path="/post/new" element={<NewPost />} />
        <Route path="/posts/:id" element={<PostPage />} />
        <Route path="/posts/:id/edit" element={<EditPost />} />
        <Route path="/people/:id" element={<ProfilePage />} />
        <Route path="/people/:id/followers" element={<FollowsPage direction="followers" />} />
        <Route path="/people/:id/following" element={<FollowsPage direction="following" />} />
        <Route path="/cars/:id" element={<CarPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
