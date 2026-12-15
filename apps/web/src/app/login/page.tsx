"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signInWithEmailAndPassword } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { homeFor, useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/data";
import { ErrorText, Field } from "@/components/ui";

export default function StaffLogin() {
  const { user, role, loading, signOut } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!loading && user && role) router.replace(homeFor(role));
  }, [loading, user, role, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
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
          <h1 className="text-xl font-semibold">Staff sign in</h1>
          <p className="text-sm text-slate-500">Dispatch, admin and field crew</p>
        </div>
        {user && !role && !loading && (
          <ErrorText>
            This account has no staff role yet. Ask an admin to set one up.{" "}
            <button type="button" className="underline" onClick={signOut}>Sign out</button>
          </ErrorText>
        )}
        <Field label="Email">
          <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password">
          <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <ErrorText>{err}</ErrorText>
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <div className="flex justify-between text-xs text-slate-500">
          <Link href="/portal/login" className="hover:underline">Client portal →</Link>
          <Link href="/setup" className="hover:underline">First-time setup</Link>
        </div>
      </form>
    </main>
  );
}
