"use client";
import { useState } from "react";
import { addDoc, serverTimestamp, updateDoc } from "firebase/firestore";
import { DEFAULT_INSPECTION_ITEMS, formatTime } from "@ops/shared";
import { useAuth } from "@/lib/auth";
import { docRef, colRef, errorMessage, userRef } from "@/lib/data";
import { useTodayLog } from "@/lib/crew";
import { compressImage, uploadImage } from "@/lib/uploads";
import { ErrorText, Field, toast } from "@/components/ui";

function StartLog({ uid, today }: { uid: string; today: string }) {
  const [truck, setTruck] = useState("");
  const [odo, setOdo] = useState("");
  const [items, setItems] = useState(DEFAULT_INSPECTION_ITEMS.map((item) => ({ item, passed: false })));
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const allPassed = items.every((i) => i.passed);

  async function addPhoto(file: File) {
    try {
      const url = await uploadImage(`daily_logs/${uid}/${Date.now()}.jpg`, await compressImage(file));
      setPhotos((p) => [...p, url]);
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  async function start(e: React.FormEvent) {
    e.preventDefault();
    if (!allPassed) return setErr("Every inspection item must pass before driving. Report failures to dispatch.");
    if (!truck.trim() || !odo) return setErr("Truck ID and starting odometer are required.");
    setBusy(true);
    try {
      await addDoc(colRef("dailyLogs"), {
        Driver_ID: userRef(uid),
        Date: today,
        Truck_ID: truck.trim(),
        Start_Odometer: Number(odo),
        End_Odometer: null,
        Pre_Trip_Inspection_Passed: true,
        Inspection_Checklist: items,
        Inspection_Notes: notes,
        Inspection_Photo_URLs: photos,
        Shift_Started_At: serverTimestamp(),
        Shift_Ended_At: null,
      });
      toast("Shift started — drive safe!");
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={start} className="space-y-4">
      <h1 className="text-lg font-semibold">Pre-trip inspection</h1>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Truck ID"><input className="input" required value={truck} onChange={(e) => setTruck(e.target.value)} /></Field>
        <Field label="Start odometer"><input className="input" required inputMode="numeric" type="number" min="0" value={odo} onChange={(e) => setOdo(e.target.value)} /></Field>
      </div>
      <div className="card divide-y">
        {items.map((it, i) => (
          <label key={it.item} className="flex items-center justify-between p-3 text-sm">
            {it.item}
            <input type="checkbox" className="h-5 w-5" checked={it.passed} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, passed: e.target.checked } : x)))} />
          </label>
        ))}
      </div>
      <Field label="Notes (damage, issues)"><textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <div>
        <span className="label">Inspection photos (optional)</span>
        <div className="flex flex-wrap gap-2">
          {photos.map((p) => <img key={p} src={p} alt="" className="h-16 w-16 rounded object-cover" />)}
          <label className="btn-secondary h-16 w-16 cursor-pointer">📷<input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => e.target.files?.[0] && addPhoto(e.target.files[0])} /></label>
        </div>
      </div>
      <ErrorText>{err}</ErrorText>
      <button className="btn-primary btn-lg w-full" disabled={busy}>{allPassed ? "Start shift" : `${items.filter((i) => !i.passed).length} item(s) not checked`}</button>
    </form>
  );
}

export default function DailyLogPage() {
  const { user } = useAuth();
  const { log, loading, today } = useTodayLog(user?.uid);
  const [endOdo, setEndOdo] = useState("");
  const [err, setErr] = useState("");

  if (!user || loading) return null;
  if (!log) return <StartLog uid={user.uid} today={today} />;

  async function endShift(e: React.FormEvent) {
    e.preventDefault();
    if (!log) return;
    const v = Number(endOdo);
    if (!endOdo || v < log.Start_Odometer) return setErr(`End odometer must be ≥ ${log.Start_Odometer}.`);
    try {
      await updateDoc(docRef("dailyLogs", log.id), { End_Odometer: v, Shift_Ended_At: serverTimestamp() });
      toast("Shift closed");
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Vehicle log · {today}</h1>
      <div className="card space-y-1 p-4 text-sm">
        <div>Truck: <strong>{log.Truck_ID}</strong></div>
        <div>Start odometer: <strong>{log.Start_Odometer.toLocaleString()}</strong></div>
        <div>Started: {log.Shift_Started_At ? formatTime(log.Shift_Started_At.toDate()) : "…"}</div>
        <div>Inspection: {log.Pre_Trip_Inspection_Passed ? "✅ passed" : "❌"}</div>
        {log.End_Odometer != null && <div>End odometer: <strong>{log.End_Odometer.toLocaleString()}</strong> ({(log.End_Odometer - log.Start_Odometer).toLocaleString()} mi)</div>}
        {log.Route_Miles != null && <div>Google Maps route: {log.Route_Miles} mi</div>}
      </div>
      {!log.Shift_Ended_At ? (
        <form onSubmit={endShift} className="card space-y-3 p-4">
          <div className="font-medium">End of shift</div>
          <Field label="End odometer (required to close the log)"><input className="input" type="number" inputMode="numeric" required value={endOdo} onChange={(e) => setEndOdo(e.target.value)} /></Field>
          <ErrorText>{err}</ErrorText>
          <button className="btn-primary btn-lg w-full">Close daily log</button>
        </form>
      ) : (
        <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">Shift closed at {formatTime(log.Shift_Ended_At.toDate())}. Thanks!</p>
      )}
    </div>
  );
}
