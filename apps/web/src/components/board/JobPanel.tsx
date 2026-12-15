"use client";
import { useEffect, useState } from "react";
import { deleteDoc, orderBy, query, updateDoc } from "firebase/firestore";
import {
  JOB_STATUSES,
  SERVICE_TYPES,
  checklistFromTemplate,
  formatDate,
  formatTime,
  groupBySection,
  type JobStatus,
  type ServiceType,
} from "@ops/shared";
import { useAuth } from "@/lib/auth";
import { colRef, docRef, errorMessage, userRef } from "@/lib/data";
import { useCollection, useDocument } from "@/lib/hooks";
import type { ClientDoc, JobDoc, LocationDoc, TemplateDoc, UserDoc } from "@/lib/types-web";
import { LocationPicker } from "../forms/JobForm";
import { ErrorText, Field, StatusBadge, toast } from "../ui";
import { CostingPanel } from "./CostingPanel";
import { InvoiceEditor } from "./InvoiceEditor";

type Tab = "details" | "costing" | "invoice" | "field";

export function JobPanel({ jobId, crew, onClose }: { jobId: string; crew: UserDoc[]; onClose: () => void }) {
  const { role } = useAuth();
  const { data: job } = useDocument<JobDoc>(docRef("jobs", jobId), `job-${jobId}`);
  const client = useDocument<ClientDoc>(job?.Client_ID ? docRef("clients", job.Client_ID.id) : null, `client-${job?.Client_ID?.id}`);
  const loc = useDocument<LocationDoc>(job?.Location_ID ? docRef("locations", job.Location_ID.id) : null, `loc-${job?.Location_ID?.id}`);
  const templates = useCollection<TemplateDoc>(query(colRef("checklistTemplates"), orderBy("Template_Name")), "templates");
  const [tab, setTab] = useState<Tab>("details");
  const [f, setF] = useState<{ service: ServiceType; hours: string; notes: string; detailed: boolean; status: JobStatus; locationId: string; address: string; destId: string }>();
  const [err, setErr] = useState("");

  useEffect(() => {
    if (job)
      setF({
        service: job.Service_Type,
        hours: String(job.Estimated_Duration_Hours),
        notes: job.Job_Notes ?? "",
        detailed: job.Requires_Detailed_Photos,
        status: job.Status,
        locationId: job.Location_ID?.id ?? "",
        address: job.Location_Address ?? "",
        destId: job.Destination_Location_ID?.id ?? "",
      });
  }, [job?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!job || !f) return null;
  const assigned = new Set((job.Assigned_Crew ?? []).map((r) => r.id));

  async function save() {
    if (!job || !f) return;
    setErr("");
    try {
      await updateDoc(docRef("jobs", job.id), {
        Service_Type: f.service,
        Estimated_Duration_Hours: Number(f.hours) || 1,
        Job_Notes: f.notes,
        Requires_Detailed_Photos: f.detailed,
        Status: f.status,
        Location_ID: f.locationId ? docRef("locations", f.locationId) : null,
        Location_Address: f.address,
        Destination_Location_ID: f.service === "Moving" && f.destId ? docRef("locations", f.destId) : null,
      });
      toast("Job saved");
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  async function toggleCrew(uid: string) {
    if (!job) return;
    const next = assigned.has(uid) ? [...assigned].filter((x) => x !== uid) : [...assigned, uid];
    await updateDoc(docRef("jobs", job.id), {
      Assigned_Crew: next.map(userRef),
      ...(next.length === 0 ? { Status: "Unassigned" } : job.Status === "Unassigned" && job.Scheduled_Date ? { Status: "Scheduled" } : {}),
    });
  }

  async function unschedule() {
    if (!job) return;
    await updateDoc(docRef("jobs", job.id), { Assigned_Crew: [], Status: "Unassigned", Scheduled_Date: "", Arrival_Window_Start: null, Arrival_Window_End: null });
    toast("Moved back to Unassigned");
  }

  async function applyTemplate(id: string) {
    const t = templates.data.find((x) => x.id === id);
    if (!t || !job) return;
    if (job.Checklist?.length && !confirm("Replace the existing checklist?")) return;
    await updateDoc(docRef("jobs", job.id), { Checklist: checklistFromTemplate(t) });
    toast(`Applied "${t.Template_Name}"`);
  }

  const tabs: [Tab, string][] = [["details", "Details"], ["costing", "Costing"], ["invoice", "Invoice"], ["field", "Field"]];

  return (
    <div className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l bg-white shadow-xl" data-testid="job-panel">
      <div className="flex items-start justify-between border-b p-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold">{client.data?.Full_Name || job.Client_Name || "Job"}</h2>
            <StatusBadge status={job.Status} />
            {job.At_Risk_Flag && <span className="badge bg-red-100 text-red-700">At risk</span>}
          </div>
          <p className="text-xs text-slate-500">
            {job.Service_Type}
            {job.Scheduled_Date && ` · ${formatDate(new Date(job.Scheduled_Date + "T12:00:00"))}`}
            {job.Arrival_Window_Start && ` · arrive ${formatTime(job.Arrival_Window_Start.toDate())}–${job.Arrival_Window_End ? formatTime(job.Arrival_Window_End.toDate()) : ""}`}
          </p>
          {client.data && (
            <p className="text-xs text-slate-500">
              <a className="hover:underline" href={`tel:${client.data.Phone_Number}`}>{client.data.Phone_Number}</a> · {client.data.Email}
            </p>
          )}
        </div>
        <button className="btn-ghost px-2" onClick={onClose} aria-label="Close panel">✕</button>
      </div>
      <div className="flex border-b px-2">
        {tabs.map(([k, l]) => (
          <button key={k} className={`px-3 py-2 text-sm ${tab === k ? "border-b-2 border-brand-600 font-medium text-brand-700" : "text-slate-500"}`} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        {tab === "details" && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Service">
                <select className="input" value={f.service} onChange={(e) => setF({ ...f, service: e.target.value as ServiceType })}>
                  {SERVICE_TYPES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </Field>
              <Field label="Status">
                <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as JobStatus })}>
                  {JOB_STATUSES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </Field>
              <Field label="Estimated hours"><input className="input" type="number" step="0.25" min="0.25" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} /></Field>
              <label className="mt-5 flex items-center gap-2 text-sm"><input type="checkbox" checked={f.detailed} onChange={(e) => setF({ ...f, detailed: e.target.checked })} /> Detailed photos</label>
            </div>
            {job.Client_ID && (
              <>
                <LocationPicker clientId={job.Client_ID.id} label={f.service === "Moving" ? "Origin" : "Location"} value={f.locationId} onChange={(id, address) => setF({ ...f, locationId: id, address })} />
                {f.service === "Moving" && <LocationPicker clientId={job.Client_ID.id} label="Destination" value={f.destId} onChange={(id) => setF({ ...f, destId: id })} />}
              </>
            )}
            {loc.data?.Access_Notes && <p className="rounded bg-amber-50 p-2 text-xs text-amber-900">Access: {loc.data.Access_Notes}</p>}
            <Field label="Job notes"><textarea className="input" rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
            <ErrorText>{err}</ErrorText>
            <button className="btn-primary" onClick={save}>Save changes</button>

            <div className="border-t pt-3">
              <div className="label">Assigned crew</div>
              <div className="flex flex-wrap gap-2">
                {crew.map((c) => (
                  <label key={c.id} className={`badge cursor-pointer border px-2 py-1 ${assigned.has(c.id) ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200"}`}>
                    <input type="checkbox" className="mr-1" checked={assigned.has(c.id)} onChange={() => toggleCrew(c.id)} />
                    {c.Full_Name}
                  </label>
                ))}
              </div>
              {job.Status !== "Unassigned" && <button className="btn-ghost mt-2 text-xs" onClick={unschedule}>Unschedule</button>}
            </div>

            <div className="border-t pt-3">
              <div className="label">Checklist ({job.Checklist?.length ?? 0} items)</div>
              <select className="input" value="" onChange={(e) => applyTemplate(e.target.value)}>
                <option value="">Apply template…</option>
                {templates.data.filter((t) => t.Service_Type === job.Service_Type).map((t) => <option key={t.id} value={t.id}>{t.Template_Name}</option>)}
              </select>
            </div>
            {role === "Admin" && (
              <button className="btn-ghost text-xs text-red-600" onClick={async () => { if (confirm("Delete this job?")) { await deleteDoc(docRef("jobs", job.id)); onClose(); } }}>
                Delete job
              </button>
            )}
          </div>
        )}
        {tab === "costing" && <CostingPanel job={job} />}
        {tab === "invoice" && <InvoiceEditor job={job} />}
        {tab === "field" && (
          <div className="space-y-3 text-sm">
            <div><span className="label">Arrival (GPS)</span>{job.GPS_Arrival_Stamp ? `${formatTime(job.GPS_Arrival_Stamp.timestamp.toDate())} @ ${job.GPS_Arrival_Stamp.coordinates.latitude.toFixed(5)}, ${job.GPS_Arrival_Stamp.coordinates.longitude.toFixed(5)}` : "—"}</div>
            <div><span className="label">Labor</span>{job.Labor_Start_Time ? formatTime(job.Labor_Start_Time.toDate()) : "—"} → {job.Labor_End_Time ? formatTime(job.Labor_End_Time.toDate()) : "—"}</div>
            <div><span className="label">Review</span>{job.Review_Rating ? `${job.Review_Rating}/5` : job.Review_Gate_Triggered_At ? "Requested" : "—"}</div>
            {groupBySection(job.Checklist ?? []).map((g) => (
              <div key={g.section}>
                <div className="label">{g.section}</div>
                <ul className="space-y-0.5">{g.items.map((i) => <li key={i.id}>{i.completed ? "✅" : "⬜"} {i.text}</li>)}</ul>
              </div>
            ))}
            <div>
              <span className="label">Photos ({job.Completion_Photos?.length ?? 0})</span>
              <div className="grid grid-cols-3 gap-2">{(job.Completion_Photos ?? []).map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" className="aspect-square w-full rounded object-cover" /></a>)}</div>
            </div>
            <div>
              <span className="label">Client signature</span>
              {job.Client_Signature_URL ? <img src={job.Client_Signature_URL} alt="Signature" className="h-20 rounded border bg-white" /> : job.Follow_Up_Signature_Sent_At ? "Sign-off link emailed" : "—"}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
