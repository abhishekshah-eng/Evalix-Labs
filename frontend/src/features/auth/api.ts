import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api/client";

export type Role = "admin" | "member";

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  is_active: boolean;
  has_password: boolean;
  has_google: boolean;
  created_at: string;
  last_login_at: string | null;
}

export const authApi = {
  config: () =>
    apiFetch<{ google: boolean; password: boolean; domains: string[] }>("/auth/config"),
  me: () => apiFetch<User>("/auth/me"),
  login: (email: string, password: string) =>
    apiFetch<User>("/auth/login", {
      method: "POST",
      body: { email, password },
    }),
  logout: () => apiFetch<void>("/auth/logout", { method: "POST" }),
  changePassword: (current: string, next: string) =>
    apiFetch<void>("/auth/password", {
      method: "POST",
      body: { current, new: next },
    }),
  users: () => apiFetch<User[]>("/auth/users"),
  addUser: (body: {
    email: string;
    name: string;
    role: Role;
    with_password: boolean;
  }) =>
    apiFetch<{ user: User; password: string | null }>("/auth/users", {
      method: "POST",
      body,
    }),
  updateUser: (
    id: string,
    body: Partial<Pick<User, "name" | "role" | "is_active">>,
  ) => apiFetch<User>(`/auth/users/${id}`, { method: "PATCH", body }),
  resetPassword: (id: string) =>
    apiFetch<{ password: string }>(`/auth/users/${id}/password`, {
      method: "POST",
    }),
  removeUser: (id: string) =>
    apiFetch<void>(`/auth/users/${id}`, { method: "DELETE" }),
};

/** Google sign-in is a full-page redirect, not a fetch. */
export const googleStartUrl = (next: string) =>
  `/api/v1/auth/google/start?next=${encodeURIComponent(next)}`;

export const useMe = () =>
  useQuery({
    queryKey: ["auth", "me"],
    queryFn: authApi.me,
    retry: false,
    staleTime: 60_000,
  });
export const useAuthConfig = () =>
  useQuery({
    queryKey: ["auth", "config"],
    queryFn: authApi.config,
    staleTime: Infinity,
  });
export const useUsers = () =>
  useQuery({ queryKey: ["auth", "users"], queryFn: authApi.users });

export function useSignIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { email: string; password: string }) =>
      authApi.login(a.email, a.password),
    onSuccess: (user) => qc.setQueryData(["auth", "me"], user),
  });
}

export function useSignOut() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: authApi.logout,
    onSettled: () => {
      qc.clear();
      window.location.assign("/login");
    },
  });
}

/** Admin changes to people refresh the list. */
export function usePeopleMutation<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => qc.invalidateQueries({ queryKey: ["auth", "users"] }),
  });
}
