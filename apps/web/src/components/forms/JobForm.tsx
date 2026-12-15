"use client";
import { useMemo, useState } from "react";
import { addDoc, orderBy, query, serverTimestamp, where } from "firebase/firestore";
import { SERVICE_TYPES, checklistFromTemplate, type ServiceType } from "@ops/shared";
import { colRef, docRef, errorMessage, ts } from "@/lib/data";
import { useCollection } from "@/lib/hooks";
import type { ClientDoc, LocationDoc, TemplateDoc } from "@/lib/types-web";
import { ErrorText, Field } from "../ui";

export function LocationPicker({
  clientId,
  value,
  onChange,
  label,
}: {
  clientId: string;
  value: string;
  onChange: (id: string, address: string) => void;
  label: string;
}) {
  const locs = useCollection<LocationDoc>(clientId ? query(colRef("locations"), where("Client_ID", "==", docRef("clients", clientId))) : null, `locs-${clientId}`);
  const [adding, setAdding] = useState(false);
  const [addr, setAddr] = useState("");
  const [lbl, setLbl] = useState(label);
  const [notes, setNotes] = useState("");

  async function add() {
    if (!addr.trim()) return;
    const ref = await addDoc(colRef("locations"), { Client_ID: docRef("clients", clientId), Label: lbl, Full_Address: addr.trim(), Coordinates: null, Access_Notes: notes });
    onChange(ref.id, addr.trim());
    setAdding(false);
    setAddr("");
  }

  return (
    <Field label={label}>
      {adding ? (
        <div className="space-y-2 rounded-md border border-dashed p-2">
          <input className="input" placeholder="Full address" value={addr} onChange={(e) => setAddr(e.target.value)} />
          <div className="flex gap-2">
            <input className="input" placeholder="Label" value={lbl} onChange={(e) => setLbl(e.target.value)} />
            <input className="input" placeholder="Access notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn-primary py-1" onClick={add}>Add</button>
            <button type="button" className="btn-ghost py-1" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <select
            className="input"
            value={value}
            disabled={!clientId}
            onChange={(e) => onChange(e.target.value, locs.data.find((l) => l.id === e.target.value)?.Full_Address ?? "")}
          >
            <option value="">— Select —</option>
            {locs.data.map((l) => (
              <option key={l.id} value={l.id}>{l.Label}: {l.Full_Address}</option>
            ))}
          </select>
          <button type="button" className="btn-secondary shrink-0" disabled={!clientId} onClick={() => setAdding(true)}>+ New</button>
        </div>
      )}
    </Field>
  );
}

export function JobForm({ clients, onSaved, defaultClientId = "" }: { clients: ClientDoc[]; onSaved: (id: string) => void; defaultClientId?: string }) {
  const templates = useCollection<TemplateDoc>(query(colRef("checklistTemplates"), orderBy("Template_Name")), "templates");
  const [f, setF] = useState({
    clientId: defaultClientId,
    service: "Moving" as ServiceType,
    locationId: "",
    address: "",
    destId: "",
    requested: "",
    hours: "3",
    detailed: false,
    notes: "",
    templateId: "",
  });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const sorted = useMemo(() => [...clients].sort((a, b) => (a.Full_Name || a.Company_Name).localeCompare(b.Full_Name || b.Company_Name)), [clients]);
  const tpls = templates.data.filter((t) => t.Service_Type === f.service);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.clientId || !f.locationId) return setErr("Client and service location are required.");
    setBusy(true);
    setErr("");
    try {
      const client = clients.find((c) => c.id === f.clientId);
      const tpl = templates.data.find((t) => t.id === f.templateId);
      const ref = await addDoc(colRef("jobs"), {
        Client_ID: docRef("clients", f.clientId),
        Location_ID: docRef("locations", f.locationId),
        Destination_Location_ID: f.service === "Moving" && f.destId ? docRef("locations", f.destId) : null,
        Service_Type: f.service,
        Assigned_Crew: [],
        Scheduled_Date: "",
        Arrival_Window_Start: null,
        Arrival_Window_End: null,
        Estimated_Duration_Hours: Number(f.hours) || 1,
        Status: "Unassigned",
        Requested_Timeline: f.requested ? ts(new Date(f.requested)) : ts(new Date()),
        Requires_Detailed_Photos: f.detailed,
        Job_Notes: f.notes,
        Checklist: tpl ? checklistFromTemplate(tpl) : [],
        Completion_Photos: [],
        Client_Signature_URL: null,
        Signed_At: null,
        Follow_Up_Signature_Sent_At: null,
        GPS_Arrival_Stamp: null,
        Labor_Start_Time: null,
        Labor_End_Time: null,
        Review_Gate_Triggered_At: null,
        Review_Rating: null,
        At_Risk_Flag: false,
        Client_Name: client?.Full_Name || client?.Company_Name || "",
        Location_Address: f.address,
        Requested_Via: "Dispatch",
        Created_At: serverTimestamp(),
      });
      onSaved(ref.id);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid grid-cols-2 gap-3">
      <Field label="Client" className="col-span-2">
        <select className="input" required value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value, locationId: "", destId: "" })}>
          <option value="">— Select client —</option>
          {sorted.map((c) => (
            <option key={c.id} value={c.id}>{c.Full_Name || "(no name)"}{c.Company_Name ? ` — ${c.Company_Name}` : ""} {c.Phone_Number}</option>
          ))}
        </select>
      </Field>
      <Field label="Service type">
        <select className="input" value={f.service} onChange={(e) => setF({ ...f, service: e.target.value as ServiceType, templateId: "" })}>
          {SERVICE_TYPES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </Field>
      <Field label="Requested by (urgency)">
        <input className="input" type="datetime-local" value={f.requested} onChange={(e) => setF({ ...f, requested: e.target.value })} />
      </Field>
      <div className="col-span-2">
        <LocationPicker clientId={f.clientId} label={f.service === "Moving" ? "Origin" : "Service location"} value={f.locationId} onChange={(id, address) => setF((x) => ({ ...x, locationId: id, address }))} />
      </div>
      {f.service === "Moving" && (
        <div className="col-span-2">
          <LocationPicker clientId={f.clientId} label="Destination" value={f.destId} onChange={(id) => setF((x) => ({ ...x, destId: id }))} />
        </div>
      )}
      <Field label="Estimated hours"><input className="input" type="number" min="0.25" step="0.25" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></Field>
      <Field label="Checklist template">
        <select className="input" value={f.templateId} onChange={(e) => setF({ ...f, templateId: e.target.value })}>
          <option value="">— None —</option>
          {tpls.map((t) => <option key={t.id} value={t.id}>{t.Template_Name}</option>)}
        </select>
      </Field>
      <label className="col-span-2 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={f.detailed} onChange={(e) => setF({ ...f, detailed: e.target.checked })} /> Requires detailed completion photos
      </label>
      <Field label="Job notes" className="col-span-2"><textarea className="input" rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <div className="col-span-2"><ErrorText>{err}</ErrorText></div>
      <div className="col-span-2 flex justify-end"><button className="btn-primary" disabled={busy}>{busy ? "Creating…" : "Create unassigned job"}</button></div>
    </form>
  );
}
