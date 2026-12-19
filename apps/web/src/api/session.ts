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

export const SESSION_KEY = ["session"] as const;

/** The signed-in user, or null. Signed-out is a normal state, not an error. */
export function useSession() {
  return useQuery({
    queryKey: SESSION_KEY,
    queryFn: async () => {
      try {
        return await api<SessionUser>("GET", "/auth/session");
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
    onSuccess: (user) => queryClient.setQueryData(SESSION_KEY, user),
  });
}

export function useSignIn() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SignInInput) => api<SessionUser>("POST", "/auth/sign-in", input),
    onSuccess: (user) => queryClient.setQueryData(SESSION_KEY, user),
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>("POST", "/auth/sign-out"),
    onSettled: () => {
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
    onSuccess: (user) => queryClient.setQueryData(SESSION_KEY, user),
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
