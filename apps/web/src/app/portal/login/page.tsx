"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { isSignInWithEmailLink, sendSignInLinkToEmail, signInWithEmailLink } from "firebase/auth";
import { auth, call } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/data";
import { ErrorText, Field } from "@/components/ui";

const EMAIL_KEY = "portalEmailForSignIn";

/** Passwordless client sign-in (Firebase email magic link). Also completes the link when opened. */
export default function PortalLogin() {
  const router = useRouter();
  const { user, role, refreshClaims, loading } = useAuth();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [needEmail, setNeedEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const started = useRef(false);

  async function link(u = auth.currentUser) {
    if (!u) return;
    await call("claimPortalAccess")({});
    await u.getIdToken(true);
    await refreshClaims();
    router.replace("/portal");
  }

  async function complete(addr: string) {
    setBusy(true);
    setErr("");
    try {
      const cred = await signInWithEmailLink(auth, addr, window.location.href);
      window.localStorage.removeItem(EMAIL_KEY);
      await link(cred.user);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (started.current) return; // a link can be used only once
    started.current = true;
    if (isSignInWithEmailLink(auth, window.location.href)) {
      const saved = window.localStorage.getItem(EMAIL_KEY);
      if (saved) complete(saved);
      else setNeedEmail(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loading && user && role === "Client") router.replace("/portal");
  }, [loading, user, role, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (needEmail) return complete(email.trim());
    setBusy(true);
    setErr("");
    try {
      await sendSignInLinkToEmail(auth, email.trim(), { url: `${window.location.origin}/portal/login`, handleCodeInApp: true });
      window.localStorage.setItem(EMAIL_KEY, email.trim());
      setSent(true);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6">
        <div>
          <h1 className="text-xl font-semibold">Client portal</h1>
          <p className="text-sm text-slate-500">
            {needEmail ? "Confirm your email to finish signing in." : "We'll email you a secure sign-in link — no password needed."}
          </p>
        </div>
        {sent ? (
          <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">
            Check <strong>{email}</strong> for your sign-in link. You can close this tab.
          </p>
        ) : (
          <>
            <Field label="Email">
              <input className="input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <ErrorText>{err}</ErrorText>
            <button className="btn-primary w-full" disabled={busy}>
              {busy ? "Please wait…" : needEmail ? "Finish sign-in" : "Email me a sign-in link"}
            </button>
            {user && !role && !needEmail && (
              <button type="button" className="btn-secondary w-full" onClick={() => link().catch((e) => setErr(errorMessage(e)))}>
                Retry account link
              </button>
            )}
          </>
        )}
      </form>
    </main>
  );
}
