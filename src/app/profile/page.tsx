"use client";

import { useMemo } from "react";
import { useAuth } from "@/components/providers/auth-provider";
import { useClient } from "@solana/react";
import { useConnectedWallet } from "@solana/kit-plugin-wallet/react";
import type { AppSolanaClient } from "@/lib/solana/client";

export default function ProfilePage() {
  const { user, session, loading } = useAuth();
  const client = useClient<AppSolanaClient>();
  const wallet = useConnectedWallet(client);
  const address = wallet?.account.address.toString() ?? "";
  const identity = useMemo(() => user?.identities?.find((item) => item.provider === "web3")?.identity_data, [user]);
  const signedInAddress = typeof identity?.custom_claims?.address === "string" ? identity.custom_claims.address : "";

  if (loading) return <div className="empty">Loading account…</div>;

  return (
    <>
      <div className="eyebrow">Account / verified identity</div>
      <h1>Your profile</h1>
      <p className="lead">Trader Arena associates an account with the Solana wallet that verified the current Supabase Web3 session.</p>
      <section className="panel" style={{ marginTop: 28 }}>
        <div className="panel-head"><div><h2>Wallet identity</h2><div className="panel-subtitle">No private keys or seed phrases are stored by Trader Arena.</div></div><span className="call-status">{user ? "AUTHENTICATED" : "PUBLIC MODE"}</span></div>
        {!user ? <div className="empty">Connect a Solana wallet and sign the authentication message to view your account profile.</div> : (
          <div className="profile-grid">
            <article className="stat-card"><div className="stat-label">Verified wallet</div><div className="stat-value" style={{ fontSize: 15, overflowWrap: "anywhere" }}>{signedInAddress || "Unavailable"}</div><div className="stat-foot">Supabase Web3 identity claim</div></article>
            <article className="stat-card"><div className="stat-label">Session</div><div className="stat-value">Active</div><div className="stat-foot">{session?.expires_at ? `Expires ${new Date(session.expires_at * 1000).toLocaleString()}` : "Expiry managed by Supabase"}</div></article>
            <article className="stat-card"><div className="stat-label">Connected wallet</div><div className="stat-value">{address ? "Connected" : "Disconnected"}</div><div className="stat-foot">Current browser wallet state</div></article>
          </div>
        )}
      </section>
    </>
  );
}
