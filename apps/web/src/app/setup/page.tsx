"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile } from "firebase/auth";
import { auth, call } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { errorMessage } from "@/lib/data";
import { ErrorText, Field } from "@/components/ui";

/** First-run: creates the first Admin account. The bootstrapAdmin function refuses once any Admin exists. */
export default function Setup() {
  const router = useRouter();
  const { refreshClaims } = useAuth();
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      try {
        const cred = await createUserWithEmailAndPassword(auth, form.email.trim(), form.password);
        await updateProfile(cred.user, { displayName: form.name });
      } catch (e: any) {
        if (e?.code !== "auth/email-already-in-use") throw e;
        await signInWithEmailAndPassword(auth, form.email.trim(), form.password);
      }
      await call<{ fullName: string }>("bootstrapAdmin")({ fullName: form.name });
      await auth.currentUser?.getIdToken(true);
      await refreshClaims();
      router.replace("/admin/settings");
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
          <h1 className="text-xl font-semibold">First-time setup</h1>
          <p className="text-sm text-slate-500">Create the first administrator. This only works while no admin exists.</p>
        </div>
        <Field label="Full name"><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Email"><input className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Password (8+ characters)"><input className="input" type="password" minLength={8} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
        <ErrorText>{err}</ErrorText>
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Setting up…" : "Create admin"}</button>
      </form>
    </main>
  );
}
