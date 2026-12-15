"use client";
import { Suspense, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { GeoPoint, serverTimestamp, updateDoc } from "firebase/firestore";
import {
  MIN_COMPLETION_PHOTOS,
  MIN_DETAILED_PHOTOS,
  completionBlockers,
  formatTime,
  groupBySection,
  type ChecklistItem,
} from "@ops/shared";
import { useAuth } from "@/lib/auth";
import { docRef, errorMessage } from "@/lib/data";
import { useDocument } from "@/lib/hooks";
import { isPassengerToday, useTodayLog } from "@/lib/crew";
import { addJobPhoto, uploadImage } from "@/lib/uploads";
import type { ClientDoc, JobDoc, LocationDoc } from "@/lib/types-web";
import { SignaturePad, type SignaturePadHandle } from "@/components/SignaturePad";
import { ErrorText, StatusBadge, toast } from "@/components/ui";

function PhotoButton({ label, onFile, small }: { label: string; onFile: (f: File) => void; small?: boolean }) {
  return (
    <label className={`btn-secondary cursor-pointer ${small ? "px-2 py-1 text-xs" : ""}`}>
      📷 {label}
      <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
    </label>
  );
}

function Section({ title, items, job, disabled }: { title: string; items: ChecklistItem[]; job: JobDoc; disabled: boolean }) {
  const [open, setOpen] = useState(items.some((i) => !i.completed));
  const done = items.filter((i) => i.completed).length;

  async function toggle(item: ChecklistItem) {
    if (item.requires_photo && !item.photo_url && !item.completed) return toast("Add the required photo first");
    await updateDoc(docRef("jobs", job.id), { Checklist: job.Checklist.map((i) => (i.id === item.id ? { ...i, completed: !i.completed } : i)) });
  }

  async function photo(item: ChecklistItem, f: File) {
    const r = await addJobPhoto(job.id, f, item.id);
    toast(r === "queued" ? "Saved offline — will upload when connected" : "Photo added");
  }

  return (
    <div className="card overflow-hidden">
      <button className="flex w-full items-center justify-between px-4 py-3 text-left font-medium" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>{title}</span>
        <span className="flex items-center gap-2 text-sm text-slate-500">{done}/{items.length} <span>{open ? "▾" : "▸"}</span></span>
      </button>
      {open && (
        <ul className="divide-y border-t">
          {items.map((i) => (
            <li key={i.id} className="flex items-center gap-3 px-4 py-3">
              <input type="checkbox" className="h-6 w-6 shrink-0" disabled={disabled} checked={i.completed} onChange={() => toggle(i)} aria-label={i.text} />
              <span className={`flex-1 text-sm ${i.completed ? "text-slate-400 line-through" : ""}`}>{i.text}</span>
              {i.requires_photo && (i.photo_url ? <img src={i.photo_url} alt="" className="h-10 w-10 rounded object-cover" /> : !disabled && <PhotoButton small label="Required" onFile={(f) => photo(i, f)} />)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function JobFlow() {
  const id = useSearchParams().get("id") ?? "";
  const { user } = useAuth();
  const { data: job, loading } = useDocument<JobDoc>(id ? docRef("jobs", id) : null, `crew-job-${id}`);
  const client = useDocument<ClientDoc>(job?.Client_ID ? docRef("clients", job.Client_ID.id) : null, `cl-${job?.Client_ID?.id}`);
  const loc = useDocument<LocationDoc>(job?.Location_ID ? docRef("locations", job.Location_ID.id) : null, `lo-${job?.Location_ID?.id}`);
  const dest = useDocument<LocationDoc>(job?.Destination_Location_ID ? docRef("locations", job.Destination_Location_ID.id) : null, `de-${job?.Destination_Location_ID?.id}`);
  const { log, today } = useTodayLog(user?.uid);
  const sig = useRef<SignaturePadHandle>(null);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  if (loading) return null;
  if (!job) return <p className="text-sm text-slate-500">Job not found or not assigned to you.</p>;
  const jref = docRef("jobs", job.id);
  const acknowledged = !!job.Safety_Acknowledged_At;
  const arrived = !!job.GPS_Arrival_Stamp;
  const completed = job.Status === "Completed";
  const blockers = completionBlockers(job);
  const canDrive = !!log || isPassengerToday(today);
  const address = loc.data?.Full_Address || job.Location_Address || "";
  const minPhotos = job.Requires_Detailed_Photos ? MIN_DETAILED_PHOTOS : MIN_COMPLETION_PHOTOS;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const enRoute = () => run(() => updateDoc(jref, { Status: "En Route" }));
  const acknowledge = () => run(() => updateDoc(jref, { Safety_Acknowledged_At: serverTimestamp() }));

  const arrive = () =>
    run(
      () =>
        new Promise<void>((resolve, reject) => {
          if (!("geolocation" in navigator)) return reject(new Error("GPS is not available on this device."));
          navigator.geolocation.getCurrentPosition(
            async (p) => {
              try {
                await updateDoc(jref, {
                  GPS_Arrival_Stamp: { coordinates: new GeoPoint(p.coords.latitude, p.coords.longitude), timestamp: serverTimestamp() },
                  Status: "In Progress",
                  Labor_Start_Time: serverTimestamp(),
                });
                toast("Arrival recorded — labor clock started");
                resolve();
              } catch (e) {
                reject(e);
              }
            },
            (e) => reject(new Error(`Location needed to record arrival: ${e.message}. Enable location access and try again.`)),
            { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 },
          );
        }),
    );

  const saveSignature = () =>
    run(async () => {
      if (!sig.current || sig.current.isEmpty()) throw new Error("Please have the client sign first.");
      const blob = await (await fetch(sig.current.toDataURL())).blob();
      const url = await uploadImage(`jobs/${job.id}/signature/client-${Date.now()}.png`, blob);
      await updateDoc(jref, { Client_Signature_URL: url, Signed_At: serverTimestamp() });
      toast("Signature saved");
    });

  const complete = () =>
    run(async () => {
      if (blockers.length) throw new Error(blockers.join(" "));
      if (!job.Client_Signature_URL && !confirm("Complete without a client signature? A sign-off link will be emailed to the client.")) return;
      await updateDoc(jref, { Status: "Completed", Labor_End_Time: serverTimestamp(), Completed_At: serverTimestamp() });
      toast("Job completed 🎉");
    });

  return (
    <div className="space-y-4">
      <Link href="/crew" className="text-sm text-brand-700">← Today</Link>

      {/* Pre-job brief */}
      <section className="card space-y-2 p-4">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-semibold">{client.data?.Full_Name || job.Client_Name}</h1>
          <StatusBadge status={job.Status} />
        </div>
        <div className="text-sm text-slate-600">{job.Service_Type} · {job.Estimated_Duration_Hours}h est.</div>
        {job.Arrival_Window_Start && <div className="text-sm">Arrival window: {formatTime(job.Arrival_Window_Start.toDate())}{job.Arrival_Window_End && `–${formatTime(job.Arrival_Window_End.toDate())}`}</div>}
        {address && <a className="block text-sm text-brand-700 underline" href={`https://maps.google.com/?q=${encodeURIComponent(address)}`} target="_blank" rel="noreferrer">📍 {address}</a>}
        {dest.data && <a className="block text-sm text-brand-700 underline" href={`https://maps.google.com/?q=${encodeURIComponent(dest.data.Full_Address)}`} target="_blank" rel="noreferrer">🏁 {dest.data.Full_Address}</a>}
        {client.data?.Phone_Number && <a className="block text-sm" href={`tel:${client.data.Phone_Number}`}>📞 {client.data.Phone_Number}</a>}
        {loc.data?.Access_Notes && <p className="rounded bg-amber-50 p-2 text-sm text-amber-900"><strong>Access:</strong> {loc.data.Access_Notes}</p>}
        {dest.data?.Access_Notes && <p className="rounded bg-amber-50 p-2 text-sm text-amber-900"><strong>Destination access:</strong> {dest.data.Access_Notes}</p>}
        {job.Job_Notes && <p className="whitespace-pre-wrap rounded bg-slate-50 p-2 text-sm">{job.Job_Notes}</p>}
        {job.Requires_Detailed_Photos && <p className="text-sm font-medium text-violet-700">📸 Detailed photos required (min {MIN_DETAILED_PHOTOS})</p>}
      </section>

      {job.Status === "Scheduled" && (
        <button className="btn-secondary btn-lg w-full" disabled={busy || !canDrive} onClick={enRoute}>
          {canDrive ? "🚚 On my way (En Route)" : "Start your vehicle log first"}
        </button>
      )}

      {/* Safety gate */}
      {!arrived && !completed && (
        <section className="card space-y-3 p-4">
          <h2 className="font-medium">Safety acknowledgment</h2>
          <p className="text-sm text-slate-600">I have reviewed the job brief and access notes, I&apos;m wearing required PPE, and I will use proper lifting technique and report hazards before starting.</p>
          {acknowledged ? (
            <p className="text-sm text-emerald-700">✅ Acknowledged</p>
          ) : (
            <>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={ack} onChange={(e) => setAck(e.target.checked)} /> I acknowledge</label>
              <button className="btn-secondary w-full" disabled={!ack || busy} onClick={acknowledge}>Confirm safety brief</button>
            </>
          )}
          <button className="btn-primary btn-lg w-full" disabled={!acknowledged || busy} onClick={arrive} data-testid="arrive">
            📍 I&apos;ve arrived — record GPS & start labor
          </button>
        </section>
      )}

      {arrived && (
        <p className="text-xs text-slate-500">
          Arrived {job.GPS_Arrival_Stamp?.timestamp ? formatTime(job.GPS_Arrival_Stamp.timestamp.toDate()) : ""} · labor started {job.Labor_Start_Time ? formatTime(job.Labor_Start_Time.toDate()) : ""}
          {job.Labor_End_Time && ` · ended ${formatTime(job.Labor_End_Time.toDate())}`}
        </p>
      )}

      {/* Checklist */}
      {(arrived || completed) && (
        <>
          <section className="space-y-2">
            <h2 className="font-medium">Checklist</h2>
            {groupBySection(job.Checklist ?? []).map((g) => <Section key={g.section} title={g.section} items={g.items} job={job} disabled={completed} />)}
            {!job.Checklist?.length && <p className="text-sm text-slate-500">No checklist for this job.</p>}
          </section>

          <section className="card space-y-3 p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-medium">Completion photos ({job.Completion_Photos?.length ?? 0}/{minPhotos}+)</h2>
              {!completed && <PhotoButton label="Add" onFile={async (f) => toast((await addJobPhoto(job.id, f)) === "queued" ? "Saved offline — will upload later" : "Photo added")} />}
            </div>
            <div className="grid grid-cols-4 gap-2">{(job.Completion_Photos ?? []).map((u) => <img key={u} src={u} alt="" className="aspect-square w-full rounded object-cover" />)}</div>
          </section>

          <section className="card space-y-3 p-4">
            <h2 className="font-medium">Client sign-off</h2>
            {job.Client_Signature_URL ? (
              <img src={job.Client_Signature_URL} alt="Client signature" className="h-24 rounded border bg-white" />
            ) : completed ? (
              <p className="text-sm text-slate-600">Not signed — the client will receive a sign-off link by email.</p>
            ) : (
              <>
                <SignaturePad ref={sig} />
                <div className="flex gap-2">
                  <button className="btn-ghost" onClick={() => sig.current?.clear()}>Clear</button>
                  <button className="btn-secondary flex-1" disabled={busy} onClick={saveSignature}>Save signature</button>
                </div>
              </>
            )}
          </section>

          {!completed && (
            <section className="space-y-2">
              {blockers.length > 0 && <ul className="list-inside list-disc text-sm text-amber-800">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>}
              <button className="btn-primary btn-lg w-full bg-emerald-600 hover:bg-emerald-700" disabled={busy || blockers.length > 0} onClick={complete} data-testid="complete">
                ✅ Mark job completed
              </button>
            </section>
          )}
        </>
      )}
      <ErrorText>{err}</ErrorText>
    </div>
  );
}

export default function CrewJobPage() {
  return (
    <Suspense>
      <JobFlow />
    </Suspense>
  );
}
