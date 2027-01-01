import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { getCurrentSession, logoutSession, type AuthAccount } from "../services/auth.service";
import { isApiClientError } from "../services/api-error";

export const authQueryKey = ["auth", "me"] as const;

type AuthStatus = "loading" | "authenticated" | "unauthenticated";

type AuthContextValue = {
  status: AuthStatus;
  account: AuthAccount | null;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const sessionQuery = useQuery({
    queryKey: authQueryKey,
    queryFn: getCurrentSession,
    retry: false,
    staleTime: 30_000,
  });

  const value = useMemo<AuthContextValue>(() => {
    const unauthenticated =
      sessionQuery.isError &&
      isApiClientError(sessionQuery.error) &&
      sessionQuery.error.status === 401;

    const status: AuthStatus = sessionQuery.isPending
      ? "loading"
      : sessionQuery.data
        ? "authenticated"
        : unauthenticated || sessionQuery.isError
          ? "unauthenticated"
          : "loading";

    return {
      status,
      account: sessionQuery.data?.account ?? null,
      refresh: async () => {
        await queryClient.invalidateQueries({ queryKey: authQueryKey });
      },
      logout: async () => {
        await logoutSession();
        queryClient.setQueryData(authQueryKey, null);
        await queryClient.invalidateQueries();
      },
    };
  }, [queryClient, sessionQuery.data, sessionQuery.error, sessionQuery.isError, sessionQuery.isPending]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return value;
}
