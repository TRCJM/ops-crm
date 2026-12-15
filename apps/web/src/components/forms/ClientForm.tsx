"use client";
import { useState } from "react";
import { addDoc, serverTimestamp, updateDoc } from "firebase/firestore";
import { toE164 } from "@ops/shared";
import { colRef, docRef, errorMessage } from "@/lib/data";
import type { ClientDoc } from "@/lib/types-web";
import { ErrorText, Field } from "../ui";

const SOURCES = ["Phone", "Quo SMS", "Referral", "Website", "Portal", "Repeat", "Other"];

export function ClientForm({ client, onSaved }: { client?: ClientDoc; onSaved: (id: string) => void }) {
  const [f, setF] = useState({
    Full_Name: client?.Full_Name ?? "",
    Phone_Number: client?.Phone_Number ?? "",
    Email: client?.Email ?? "",
    Company_Name: client?.Company_Name ?? "",
    Lead_Source: client?.Lead_Source ?? "Phone",
    Label: "HQ",
    Full_Address: "",
    Access_Notes: "",
  });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const data = {
        Full_Name: f.Full_Name.trim(),
        Phone_Number: f.Phone_Number ? toE164(f.Phone_Number) : "",
        Email: f.Email.trim().toLowerCase(),
        Company_Name: f.Company_Name.trim(),
        Lead_Source: f.Lead_Source,
      };
      let id = client?.id;
      if (id) await updateDoc(docRef("clients", id), data);
      else id = (await addDoc(colRef("clients"), { ...data, QuickBooks_Customer_ID: null, Created_At: serverTimestamp() })).id;
      if (f.Full_Address.trim())
        await addDoc(colRef("locations"), {
          Client_ID: docRef("clients", id),
          Label: f.Label || "Site",
          Full_Address: f.Full_Address.trim(),
          Coordinates: null,
          Access_Notes: f.Access_Notes,
        });
      onSaved(id);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-2 gap-3">
      <Field label="Full name" className="col-span-2"><input className="input" required value={f.Full_Name} onChange={set("Full_Name")} /></Field>
      <Field label="Mobile phone"><input className="input" type="tel" value={f.Phone_Number} onChange={set("Phone_Number")} placeholder="(555) 123-4567" /></Field>
      <Field label="Email"><input className="input" type="email" value={f.Email} onChange={set("Email")} /></Field>
      <Field label="Company"><input className="input" value={f.Company_Name} onChange={set("Company_Name")} /></Field>
      <Field label="Lead source">
        <select className="input" value={f.Lead_Source} onChange={set("Lead_Source")}>
          {SOURCES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </Field>
      <div className="col-span-2 mt-2 border-t pt-3 text-xs font-medium text-slate-500">{client ? "Add another location (optional)" : "Primary location (optional)"}</div>
      <Field label="Label"><input className="input" value={f.Label} onChange={set("Label")} placeholder="Origin / HQ / Site B" /></Field>
      <Field label="Address"><input className="input" value={f.Full_Address} onChange={set("Full_Address")} placeholder="123 Main St, City, ST" /></Field>
      <Field label="Access notes" className="col-span-2"><textarea className="input" rows={2} value={f.Access_Notes} onChange={set("Access_Notes")} placeholder="Gate code, freight elevator, parking…" /></Field>
      <div className="col-span-2"><ErrorText>{err}</ErrorText></div>
      <div className="col-span-2 flex justify-end"><button className="btn-primary" disabled={busy}>{busy ? "Saving…" : "Save client"}</button></div>
    </form>
  );
}
