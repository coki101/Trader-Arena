"use client";

import { useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { useAuth } from "@/components/providers/auth-provider";

export default function SettingsPage() {
  const { user } = useAuth();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function signOut() {
    const supabase = getBrowserSupabase();
    if (!supabase) {
      setMessage("Supabase browser configuration is missing.");
      return;
    }
    setBusy(true);
    setMessage("");
    const { error } = await supabase.auth.signOut();
    setBusy(false);
    setMessage(error ? error.message : "Signed out of this browser session.");
  }

  return (
    <>
      <div className="eyebrow">Account / preferences</div>
      <h1>Settings</h1>
      <p className="lead">Manage the current browser session and review the data-handling boundaries.</p>
      <section className="panel" style={{ marginTop: 28 }}>
        <div className="panel-head"><div><h2>Session</h2><div className="panel-subtitle">{user ? "A verified wallet session is active." : "You are browsing publicly."}</div></div></div>
        <div className="form-row"><button className="button button-quiet" onClick={signOut} disabled={!user || busy}>{busy ? "Signing out…" : "Sign out"}</button></div>
        {message ? <div className="form-help" role="status">{message}</div> : null}
      </section>
      <section className="panel" style={{ marginTop: 18 }}>
        <h2>Security and privacy</h2>
        <ul className="form-help">
          <li>Wallet authentication uses a signed message; it does not submit a blockchain transaction.</li>
          <li>Trader Arena never asks for seed phrases or private keys.</li>
          <li>Tracked wallet activity is public blockchain data. Connecting a wallet does not claim ownership of other addresses.</li>
          <li>Server credentials remain server-side and must never use the NEXT_PUBLIC_ prefix.</li>
        </ul>
      </section>
    </>
  );
}
