"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { call } from "@/lib/firebase";
import { errorMessage } from "@/lib/data";
import { SignaturePad, type SignaturePadHandle } from "@/components/SignaturePad";
import { ErrorText, Field } from "@/components/ui";

interface Summary {
  serviceType: string;
  scheduledDate: string;
  clientName: string;
  address: string;
  photos: string[];
  checklist: { section: string; text: string; completed: boolean }[];
  signed: boolean;
}

/** Public, token-gated job sign-off page linked from the follow-up email. */
function SignOff() {
  const token = useSearchParams().get("t") ?? "";
  const [data, setData] = useState<Summary | null>(null);
  const [err, setErr] = useState("");
  const [name, setName] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const sig = useRef<SignaturePadHandle>(null);

  useEffect(() => {
    call<{ token: string }, Summary>("getSignOff")({ token })
      .then((r) => setData(r.data))
      .catch((e) => setErr(errorMessage(e)));
  }, [token]);

  async function submit() {
    if (!sig.current || sig.current.isEmpty() || !name.trim()) return setErr("Please type your name and sign.");
    setBusy(true);
    setErr("");
    try {
      await call("submitSignOff")({ token, signaturePng: sig.current.toDataURL(), signerName: name.trim() });
      setDone(true);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (err && !data) return <main className="mx-auto max-w-lg p-6"><ErrorText>{err}</ErrorText></main>;
  if (!data) return <main className="p-6 text-center text-sm text-slate-500">Loading…</main>;

  return (
    <main className="mx-auto max-w-lg space-y-4 p-4">
      <h1 className="text-xl font-semibold">Job sign-off</h1>
      <div className="card p-4 text-sm">
        <div className="font-medium">{data.serviceType} · {data.scheduledDate}</div>
        <div className="text-slate-600">{data.clientName}</div>
        <div className="text-slate-500">{data.address}</div>
      </div>
      {data.photos.length > 0 && (
        <div className="grid grid-cols-3 gap-2">{data.photos.map((p) => <a key={p} href={p} target="_blank" rel="noreferrer"><img src={p} alt="" className="aspect-square w-full rounded object-cover" /></a>)}</div>
      )}
      {data.checklist.length > 0 && (
        <ul className="card space-y-1 p-4 text-sm">{data.checklist.map((c, i) => <li key={i}>{c.completed ? "✅" : "⬜"} {c.text}</li>)}</ul>
      )}
      {data.signed || done ? (
        <p className="rounded-md bg-emerald-50 p-4 text-emerald-800">Thank you — this job has been signed off.</p>
      ) : (
        <div className="card space-y-3 p-4">
          <Field label="Your name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <SignaturePad ref={sig} />
          <ErrorText>{err}</ErrorText>
          <div className="flex gap-2">
            <button className="btn-ghost" onClick={() => sig.current?.clear()}>Clear</button>
            <button className="btn-primary flex-1" disabled={busy} onClick={submit}>I approve the completed work</button>
          </div>
        </div>
      )}
    </main>
  );
}

export default function SignOffPage() {
  return (
    <Suspense>
      <SignOff />
    </Suspense>
  );
}
