"use client";
import { useEffect, useState } from "react";
import { setDoc } from "firebase/firestore";
import { DEFAULT_SETTINGS, type Locks, type Settings } from "@ops/shared";
import { call } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { docRef, errorMessage } from "@/lib/data";
import { useDocument } from "@/lib/hooks";
import { Empty, ErrorText, Field, toast } from "@/components/ui";

export default function SettingsPage() {
  const { role } = useAuth();
  const saved = useDocument<Settings>(docRef("system", "settings"), "settings");
  const locks = useDocument<Locks>(docRef("system", "locks"), "locks");
  const [s, setS] = useState<Settings>(DEFAULT_SETTINGS);
  const [err, setErr] = useState("");

  useEffect(() => {
    setS({ ...DEFAULT_SETTINGS, Portal_Base_URL: typeof window !== "undefined" ? window.location.origin : "", ...(saved.data ?? {}) });
  }, [saved.data]);

  if (role !== "Admin") return <Empty>Admins only.</Empty>;
  const set = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setS({ ...s, [k]: e.target.type === "number" ? Number(e.target.value) : e.target.value });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      const { id: _id, ...data } = s as Settings & { id?: string };
      await setDoc(docRef("system", "settings"), data, { merge: true });
      toast("Settings saved");
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  async function connectQbo() {
    try {
      const r = await call<unknown, { url: string }>("qboConnect")({});
      window.open(r.data.url, "_blank", "noopener");
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4">
      <h1 className="text-lg font-semibold">Settings</h1>
      <form onSubmit={save} className="card grid grid-cols-2 gap-3 p-4">
        <Field label="Business name" className="col-span-2"><input className="input" value={s.Business_Name} onChange={set("Business_Name")} /></Field>
        <Field label="Mileage rate ($/mile)"><input className="input" type="number" step="0.01" value={s.Mileage_Rate} onChange={set("Mileage_Rate")} /></Field>
        <div />
        <Field label="Overhead rule">
          <select className="input" value={s.Overhead_Mode} onChange={set("Overhead_Mode")}>
            <option value="per_hour">$ per labor hour</option>
            <option value="percent_revenue">% of revenue</option>
            <option value="flat_per_job">Flat $ per job</option>
          </select>
        </Field>
        <Field label="Overhead value"><input className="input" type="number" step="0.01" value={s.Overhead_Value} onChange={set("Overhead_Value")} /></Field>
        <Field label="Google Review link" className="col-span-2"><input className="input" type="url" value={s.Google_Review_URL} onChange={set("Google_Review_URL")} placeholder="https://g.page/r/…/review" /></Field>
        <Field label="Portal base URL (for emailed links)" className="col-span-2"><input className="input" type="url" value={s.Portal_Base_URL} onChange={set("Portal_Base_URL")} /></Field>
        <Field label="Dispatch alert phone (E.164)"><input className="input" value={s.Dispatch_Alert_Phone} onChange={set("Dispatch_Alert_Phone")} placeholder="+15551234567" /></Field>
        <Field label="Dispatch alert email"><input className="input" type="email" value={s.Dispatch_Alert_Email} onChange={set("Dispatch_Alert_Email")} /></Field>
        <div className="col-span-2"><ErrorText>{err}</ErrorText></div>
        <div className="col-span-2 flex justify-end"><button className="btn-primary">Save settings</button></div>
      </form>

      <div className="card space-y-2 p-4">
        <h2 className="font-medium">QuickBooks Online</h2>
        <p className="text-sm text-slate-600">Approved quotes become QBO invoices; QBO payments mark them paid here.</p>
        <button className="btn-secondary" onClick={connectQbo}>Connect QuickBooks</button>
      </div>

      <div className="card p-4 text-sm">
        <h2 className="font-medium">Availability lock</h2>
        <p className="text-slate-600">
          Crew availability locks every Thursday at 11:00 PM Pacific for the following week. Currently locked through the week of{" "}
          <strong>{locks.data?.lockedThroughWeekStart ?? "—"}</strong>.
        </p>
      </div>
    </main>
  );
}
