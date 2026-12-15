"use client";
import { useEffect, useState } from "react";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { STAFF_ROLES, type Role } from "@ops/shared";
import { db, call } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { colRef, docRef, errorMessage } from "@/lib/data";
import { useCollection } from "@/lib/hooks";
import type { UserDoc } from "@/lib/types-web";
import { Empty, ErrorText, Field, Modal, toast } from "@/components/ui";

function WageCell({ uid }: { uid: string }) {
  const [wage, setWage] = useState("");
  useEffect(() => {
    getDoc(doc(db, "Users", uid, "Private", "comp")).then((s) => setWage(String(s.data()?.Hourly_Wage ?? 0)));
  }, [uid]);
  return (
    <input
      className="input w-24 py-1"
      type="number"
      step="0.25"
      value={wage}
      onChange={(e) => setWage(e.target.value)}
      onBlur={async () => {
        await setDoc(doc(db, "Users", uid, "Private", "comp"), { Hourly_Wage: Number(wage) || 0 });
        toast("Wage updated");
      }}
      aria-label="Hourly wage"
    />
  );
}

function CreateUser({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ fullName: "", email: "", phone: "", password: "", role: "Field_Crew" as Role, hourlyWage: "20" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="grid grid-cols-2 gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr("");
        try {
          await call("createStaffUser")({ ...f, hourlyWage: Number(f.hourlyWage) });
          onDone();
        } catch (e) {
          setErr(errorMessage(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label="Full name" className="col-span-2"><input className="input" required value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
      <Field label="Email"><input className="input" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      <Field label="Phone"><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      <Field label="Temporary password"><input className="input" type="text" minLength={8} required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
      <Field label="Role">
        <select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
          {STAFF_ROLES.map((r) => <option key={r}>{r}</option>)}
        </select>
      </Field>
      <Field label="Hourly wage ($)"><input className="input" type="number" step="0.25" value={f.hourlyWage} onChange={(e) => setF({ ...f, hourlyWage: e.target.value })} /></Field>
      <div className="col-span-2"><ErrorText>{err}</ErrorText></div>
      <div className="col-span-2 flex justify-end"><button className="btn-primary" disabled={busy}>Create user</button></div>
    </form>
  );
}

export default function UsersPage() {
  const { role } = useAuth();
  const users = useCollection<UserDoc>(colRef("users"), "users-all");
  const [create, setCreate] = useState(false);
  if (role !== "Admin") return <Empty>Admins only.</Empty>;
  const sorted = [...users.data].sort((a, b) => a.Role.localeCompare(b.Role) || a.Full_Name.localeCompare(b.Full_Name));

  return (
    <main className="mx-auto max-w-5xl p-4">
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-lg font-semibold">Team</h1>
        <button className="btn-primary" onClick={() => setCreate(true)}>+ Add team member</button>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr><th className="p-2">Name</th><th className="p-2">Email</th><th className="p-2">Phone</th><th className="p-2">Role</th><th className="p-2">Wage /hr</th><th className="p-2">Active</th></tr>
          </thead>
          <tbody className="divide-y">
            {sorted.map((u) => (
              <tr key={u.id}>
                <td className="p-2 font-medium">{u.Full_Name}</td>
                <td className="p-2">{u.Email}</td>
                <td className="p-2">{u.Phone_Number}</td>
                <td className="p-2">
                  <select className="input py-1" value={u.Role} onChange={(e) => updateDoc(docRef("users", u.id), { Role: e.target.value }).catch((e) => toast(errorMessage(e)))}>
                    {STAFF_ROLES.map((r) => <option key={r}>{r}</option>)}
                  </select>
                </td>
                <td className="p-2"><WageCell uid={u.id} /></td>
                <td className="p-2"><input type="checkbox" checked={u.Active} onChange={(e) => updateDoc(docRef("users", u.id), { Active: e.target.checked })} aria-label="Active" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">Changing role or deactivating signs the person out on their next request. Wages are visible only to admins and the worker.</p>
      <Modal open={create} onClose={() => setCreate(false)} title="Add team member"><CreateUser onDone={() => { setCreate(false); toast("User created"); }} /></Modal>
    </main>
  );
}
