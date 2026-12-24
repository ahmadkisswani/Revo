import type { GoogleSignInInput, Passkey, SessionUser } from "@revo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError, api } from "./client";
import { SESSION_KEY, rememberAccount } from "./session";

const PASSKEYS_KEY = ["auth", "passkeys"] as const;

export interface GoogleConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

export interface AuthConfig {
  google: GoogleConfig | null;
  /** Where resized photos load from; null means through the Worker. */
  photoCdn?: string | null;
}

/** Public settings from the server. Google stays hidden until it is set up there. */
export const authConfigQuery = {
  queryKey: ["auth", "config"],
  queryFn: () => api<AuthConfig>("GET", "/auth/config"),
  staleTime: 5 * 60_000,
} as const;

export function useAuthConfig() {
  return useQuery(authConfigQuery);
}

/** A failed passkey or Google step, as an error code the page can translate. */
export class SignInProblem extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

function codeOf(failure: unknown, fallback: string) {
  if (failure instanceof SignInProblem) return failure.code;
  if (failure instanceof ApiRequestError) return Object.values(failure.fields)[0] ?? fallback;
  // The person closed the browser's passkey sheet or the Google window.
  if (failure instanceof Error && failure.name === "NotAllowedError") return "passkey.cancelled";
  return fallback;
}

/**
 * The server no longer has this passkey (it was removed). Where the browser supports it, ask the
 * phone or password manager to drop it too, so it stops being offered for Revo.
 */
function forgetPasskey(credentialId: string) {
  const signal = (
    window.PublicKeyCredential as unknown as {
      signalUnknownCredential?: (options: { rpId: string; credentialId: string }) => Promise<void>;
    }
  )?.signalUnknownCredential;
  signal?.({ rpId: location.hostname, credentialId }).catch(() => undefined);
}

export function passkeysSupported() {
  return typeof window !== "undefined" && "PublicKeyCredential" in window;
}

/** Shared ending of every sign-in: Revo's own session is now set by the server. */
function useSignedIn() {
  const queryClient = useQueryClient();
  return (user: SessionUser) => {
    queryClient.clear();
    queryClient.setQueryData(SESSION_KEY, user);
    rememberAccount(user);
  };
}

export function usePasskeySignIn() {
  const signedIn = useSignedIn();
  return useMutation({
    mutationFn: async () => {
      // Loaded only when someone taps the button, so the first page stays small.
      const { startAuthentication } = await import("@simplewebauthn/browser");
      try {
        const optionsJSON = await api<Parameters<typeof startAuthentication>[0]["optionsJSON"]>(
          "POST",
          "/auth/passkeys/sign-in/options",
        );
        const response = await startAuthentication({ optionsJSON });
        try {
          return await api<SessionUser>("POST", "/auth/passkeys/sign-in/verify", { response });
        } catch (failure) {
          if (codeOf(failure, "") === "passkey.unknown") forgetPasskey(response.id);
          throw failure;
        }
      } catch (failure) {
        throw new SignInProblem(codeOf(failure, "passkey.failed"));
      }
    },
    onSuccess: signedIn,
  });
}

export function usePasskeys() {
  return useQuery({ queryKey: PASSKEYS_KEY, queryFn: () => api<Passkey[]>("GET", "/auth/passkeys") });
}

export function useAddPasskey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { startRegistration } = await import("@simplewebauthn/browser");
      try {
        const optionsJSON = await api<Parameters<typeof startRegistration>[0]["optionsJSON"]>(
          "POST",
          "/auth/passkeys/register/options",
        );
        const response = await startRegistration({ optionsJSON });
        return await api<Passkey>("POST", "/auth/passkeys/register/verify", { response });
      } catch (failure) {
        // InvalidStateError: this device already has a Revo passkey for the account.
        if (failure instanceof Error && failure.name === "InvalidStateError")
          throw new SignInProblem("passkey.exists");
        throw new SignInProblem(codeOf(failure, "passkey.failed"));
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: PASSKEYS_KEY }),
  });
}

export function useRemovePasskey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>("DELETE", `/auth/passkeys/${encodeURIComponent(id)}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: PASSKEYS_KEY }),
  });
}

/** Set while the person is away at Google after a blocked pop-up. */
export const GOOGLE_REDIRECT_FLAG = "revo.googleRedirect";

type FirebaseAuth = { auth: typeof import("firebase/auth"); instance: import("firebase/auth").Auth };
let loading: Promise<FirebaseAuth> | null = null;
/** Set once Firebase is downloaded, so a tap can open Google's window straight away. */
let ready: FirebaseAuth | null = null;

function firebaseAuth(config: GoogleConfig): Promise<FirebaseAuth> {
  loading ??= Promise.all([import("firebase/app"), import("firebase/auth")]).then(
    ([{ initializeApp, getApps }, auth]) => {
      const app = getApps()[0] ?? initializeApp(config);
      ready = { auth, instance: auth.getAuth(app) };
      return ready;
    },
  );
  // A failed download (bad network) can be tried again on the next tap.
  loading.catch(() => (loading = null));
  return loading;
}

/**
 * Downloads Firebase as soon as the sign-in screen shows Google. Phones only open Google's window
 * when it is opened by the tap itself: if the download happened after the tap, Safari blocked the
 * window and the first try got stuck (the second worked, Firebase being there by then).
 */
export function preloadGoogle(config: GoogleConfig | null | undefined) {
  if (config) void firebaseAuth(config).catch(() => undefined);
}

/**
 * Opens Google's window right inside the tap (call it from the click handler, before anything
 * waits). Returns null when Firebase isn't downloaded yet; the sign-in then downloads it first.
 */
export function openGooglePopup(): Promise<import("firebase/auth").UserCredential> | null {
  if (!ready) return null;
  const provider = new ready.auth.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return ready.auth.signInWithPopup(ready.instance, provider);
}

/**
 * Google through Firebase Authentication: Firebase shows Google's window and hands back an ID
 * token, the Worker checks it and starts a normal Revo session, and Firebase is signed out
 * again straight away, so Revo's session is the only one.
 */
export function useGoogleSignIn() {
  const signedIn = useSignedIn();
  const { data } = useAuthConfig();
  return useMutation({
    mutationFn: async (
      mode:
        "popup" | "redirect-result" | { opened: Promise<import("firebase/auth").UserCredential> } = "popup",
    ) => {
      const config = data?.google;
      if (!config) throw new SignInProblem("google.failed");
      const { auth, instance } = await firebaseAuth(config);
      try {
        let credential;
        if (typeof mode === "object") {
          // The window was opened by the tap itself (openGooglePopup).
          try {
            credential = await mode.opened;
          } catch (failure) {
            if ((failure as { code?: string }).code !== "auth/popup-blocked") throw failure;
            // Still blocked (some browsers): go to Google in this tab and come back.
            const provider = new auth.GoogleAuthProvider();
            provider.setCustomParameters({ prompt: "select_account" });
            sessionStorage.setItem(GOOGLE_REDIRECT_FLAG, "1");
            await auth.signInWithRedirect(instance, provider);
            return null;
          }
        } else if (mode === "redirect-result") {
          sessionStorage.removeItem(GOOGLE_REDIRECT_FLAG);
          credential = await auth.getRedirectResult(instance);
          // Back from Google with no answer: the browser kept it from us (Safari, private mode).
          // Say so, instead of showing the sign-in screen as if nothing happened.
          if (!credential) throw new SignInProblem("google.unfinished");
        } else {
          const provider = new auth.GoogleAuthProvider();
          provider.setCustomParameters({ prompt: "select_account" });
          try {
            credential = await auth.signInWithPopup(instance, provider);
          } catch (failure) {
            // Some phones block pop-ups: go to Google in this tab and come back.
            if ((failure as { code?: string }).code === "auth/popup-blocked") {
              sessionStorage.setItem(GOOGLE_REDIRECT_FLAG, "1");
              await auth.signInWithRedirect(instance, provider);
              return null;
            }
            throw failure;
          }
        }
        const input: GoogleSignInInput = { idToken: await credential.user.getIdToken() };
        return await api<SessionUser>("POST", "/auth/google", input);
      } catch (failure) {
        if (failure instanceof SignInProblem) throw failure;
        const code = (failure as { code?: string }).code;
        if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
          throw new SignInProblem("google.cancelled");
        }
        throw new SignInProblem(codeOf(failure, "google.failed"));
      } finally {
        await auth.signOut(instance).catch(() => undefined);
      }
    },
    onSuccess: (user) => {
      if (user) signedIn(user);
    },
  });
}

/** The Google account connected to this Revo account (Me page). */
export function useGoogleIdentity() {
  return useQuery({
    queryKey: ["auth", "google"],
    queryFn: () => api<{ google: { email: string } | null }>("GET", "/auth/google"),
  });
}

/** Me → Connect Google: a Google window, then the server adds it to the signed-in account. */
export function useConnectGoogle() {
  const queryClient = useQueryClient();
  const { data } = useAuthConfig();
  return useMutation({
    mutationFn: async () => {
      const config = data?.google;
      if (!config) throw new SignInProblem("google.failed");
      const { auth, instance } = await firebaseAuth(config);
      try {
        const provider = new auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        const credential = await auth.signInWithPopup(instance, provider);
        const input: GoogleSignInInput = { idToken: await credential.user.getIdToken() };
        return await api<{ email: string }>("POST", "/auth/google/link", input);
      } catch (failure) {
        const code = (failure as { code?: string }).code;
        if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
          throw new SignInProblem("google.cancelled");
        }
        throw new SignInProblem(codeOf(failure, "google.failed"));
      } finally {
        await auth.signOut(instance).catch(() => undefined);
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["auth", "google"] }),
  });
}
