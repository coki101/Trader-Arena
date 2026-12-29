"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useClient } from "@solana/react";
import { useConnectedWallet } from "@solana/kit-plugin-wallet/react";
import type { AppSolanaClient } from "@/lib/solana/client";
import { matchesWallet } from "@/modules/auth/wallet-auth";

export type AuthUser = {
  id: string;
  handle: string | null;
  display_name: string | null;
  wallet_address: string;
};

type AuthState = {
  user: AuthUser | null;
  loading: boolean;
  refreshSession: () => Promise<AuthUser | null>;
};

const AuthContext = createContext<AuthState>({
  user: null,
  loading: true,
  refreshSession: async () => null,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const client = useClient<AppSolanaClient>();
  const wallet = useConnectedWallet(client);
  const [rawUser, setRawUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/session", {
        credentials: "same-origin",
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({})) as { user?: AuthUser | null };
      const nextUser = response.ok ? data.user ?? null : null;
      setRawUser(nextUser);
      return nextUser;
    } catch {
      setRawUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/auth/session", { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => response.ok
        ? await response.json() as { user?: AuthUser | null }
        : { user: null })
      .then((data) => {
        if (active) setRawUser(data.user ?? null);
      })
      .catch(() => {
        if (active) setRawUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const address = wallet?.account.address.toString();
  const user = matchesWallet(rawUser, address) ? rawUser : null;
  const value = useMemo(() => ({ user, loading, refreshSession }), [user, loading, refreshSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
