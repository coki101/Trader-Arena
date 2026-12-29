"use client";

import type { ReactNode } from "react";
import { SolanaProvider } from "@/components/providers/solana-provider";
import { AuthProvider } from "@/components/providers/auth-provider";

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <SolanaProvider>
      <AuthProvider>{children}</AuthProvider>
    </SolanaProvider>
  );
}
