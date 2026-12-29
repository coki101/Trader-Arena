"use client";

import { useEffect, useRef, useState } from "react";
import { useClient } from "@solana/react";
import {
  useConnect,
  useConnectedWallet,
  useDisconnect,
  useIsWalletReady,
  useWallets,
} from "@solana/kit-plugin-wallet/react";
import type { AppSolanaClient } from "@/lib/solana/client";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { useAuth } from "@/components/providers/auth-provider";
import { signInWithWallet } from "@/modules/auth/wallet-auth";

export function WalletConnect() {
  const client = useClient<AppSolanaClient>();
  const wallets = useWallets(client);
  const wallet = useConnectedWallet(client);
  const ready = useIsWalletReady(client);
  const { dispatchAsync: connect, isRunning: connecting } = useConnect(client);
  const { dispatchAsync: disconnect, isRunning: disconnecting } = useDisconnect(client);
  const { user, session } = useAuth();
  const [authPending, setAuthPending] = useState(false);
  const [notice, setNotice] = useState("");
  const busy = useRef(false);
  const lifecycle = useRef<AbortController | null>(null);
  const supabase = getBrowserSupabase();

  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    return () => controller.abort();
  }, [wallet?.account.address]);

  useEffect(() => {
    if (!supabase || !user || !wallet) return;
    void supabase.from("connected_wallets").upsert({
      user_id: user.id,
      wallet_address: wallet.account.address.toString(),
      provider: wallet.wallet.name,
      verified_at: new Date().toISOString(),
    }, { onConflict: "user_id,wallet_address", ignoreDuplicates: true }).then(({ error }) => {
      if (error) setNotice("Wallet is authenticated, but could not be saved to the connected-wallet list.");
    });
  }, [supabase, user?.id, wallet?.account.address]);

  async function handleSignIn() {
    if (!supabase || !wallet || busy.current) return;
    const controller = lifecycle.current;
    if (!controller || controller.signal.aborted) return;
    busy.current = true;
    setAuthPending(true);
    setNotice("");
    try {
      await signInWithWallet(supabase.auth, client, controller.signal);
      setNotice("Wallet verified. Session active.");
    } catch (error) {
      if (!controller.signal.aborted) {
        setNotice(error instanceof Error ? error.message : "Wallet authentication failed.");
      }
    } finally {
      busy.current = false;
      setAuthPending(false);
    }
  }

  async function handleDisconnect() {
    if (busy.current) return;
    busy.current = true;
    setNotice("");
    try {
      if (supabase && session) {
        const { error } = await supabase.auth.signOut({ scope: "local" });
        if (error) throw error;
      }
      await disconnect();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Disconnect failed.");
    } finally {
      busy.current = false;
    }
  }

  return (
    <div className="wallet-control">
      {!wallet ? (
        <div className="wallet-options">
          {wallets.length === 0 ? (
            <span className="muted small">Install a Solana Wallet Standard wallet.</span>
          ) : wallets.map((candidate) => (
            <button
              className="button button-quiet"
              key={candidate.name}
              disabled={!ready || connecting}
              onClick={() => connect(candidate).catch((error) => setNotice(error instanceof Error ? error.message : "Connection failed."))}
              type="button"
            >
              {candidate.icon ? <img src={candidate.icon} alt="" className="wallet-icon" /> : null}
              {connecting ? "Connecting…" : candidate.name}
            </button>
          ))}
        </div>
      ) : (
        <div className="wallet-options">
          <span className="wallet-address">{wallet.account.address.toString().slice(0, 5)}…{wallet.account.address.toString().slice(-5)}</span>
          {user ? (
            <span className="verified-label">VERIFIED</span>
          ) : (
            <button className="button button-primary" type="button" disabled={!supabase || authPending} onClick={handleSignIn}>
              {authPending ? "Signing…" : "Verify wallet"}
            </button>
          )}
          <button className="button button-quiet" type="button" disabled={disconnecting} onClick={handleDisconnect}>
            Disconnect
          </button>
        </div>
      )}
      {notice ? <span role="status" className="wallet-notice">{notice}</span> : null}
      {!supabase && wallet ? <span className="wallet-notice">Configure Supabase Web3 Auth to verify this wallet.</span> : null}
    </div>
  );
}
