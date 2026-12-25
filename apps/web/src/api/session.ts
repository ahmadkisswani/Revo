import type {
  ForgotPasswordInput,
  ResetPasswordInput,
  SessionUser,
  SignInInput,
  SignUpInput,
  VerifyEmailInput,
} from "@revo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError, api } from "./client";
import { forgetCache } from "./persist";

export const SESSION_KEY = ["session"] as const;

/** The signed-in user, or null. Signed-out is a normal state, not an error. */
export function useSession() {
  return useQuery({
    queryKey: SESSION_KEY,
    queryFn: async () => {
      try {
        const user = await api<SessionUser>("GET", "/auth/session");
        rememberAccount();
        return user;
      } catch (error) {
        if (error instanceof ApiRequestError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 5 * 60_000,
  });
}

export function useSignUp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SignUpInput) => api<SessionUser>("POST", "/auth/sign-up", input),
    onSuccess: (user) => (queryClient.setQueryData(SESSION_KEY, user), rememberAccount()),
  });
}

export function useSignIn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SignInInput) => api<SessionUser>("POST", "/auth/sign-in", input),
    onSuccess: (user) => (queryClient.setQueryData(SESSION_KEY, user), rememberAccount(user)),
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>("POST", "/auth/sign-out"),
    onSettled: () => {
      // Nothing of this person stays on the phone: saved data, saved photos, other tabs (ADR 0069).
      void forgetCache(queryClient);
      queryClient.clear();
      queryClient.setQueryData(SESSION_KEY, null);
    },
  });
}

/** Asks for a new confirmation code (once a minute at most). */
export function useSendEmailCode() {
  return useMutation({ mutationFn: () => api<void>("POST", "/auth/email/code") });
}

export function useVerifyEmail() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: VerifyEmailInput) => api<SessionUser>("POST", "/auth/email/verify", input),
    onSuccess: (user) => (queryClient.setQueryData(SESSION_KEY, user), rememberAccount()),
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: (input: ForgotPasswordInput) => api<void>("POST", "/auth/password/forgot", input),
  });
}

/** A right code sets the new password and signs the person in on this device. */
export function useResetPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ResetPasswordInput) => api<SessionUser>("POST", "/auth/password/reset", input),
    onSuccess: (user) => {
      queryClient.clear();
      queryClient.setQueryData(SESSION_KEY, user);
    },
  });
}

/**
 * This phone has been signed in before (a flag only, no account details). The landing page then
 * leads with "Sign in" instead of "Create your account".
 */
const HAD_ACCOUNT = "revo.hadAccount";
/** Signing in cancelled a deletion (ADR 0043): Home says "welcome back" once. */
export const WELCOME_BACK = "revo.welcomeBack";

export function rememberAccount(user?: object) {
  try {
    localStorage.setItem(HAD_ACCOUNT, "1");
    if (user && "deletionCancelled" in user && user.deletionCancelled)
      sessionStorage.setItem(WELCOME_BACK, "1");
  } catch {
    // storage unavailable: the landing page just shows the usual order
  }
}
export function hadAccount(): boolean {
  try {
    return localStorage.getItem(HAD_ACCOUNT) === "1";
  } catch {
    return false;
  }
}
