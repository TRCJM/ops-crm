"use client";
import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { deleteDoc, orderBy, query, where } from "firebase/firestore";
import { formatMoney } from "@ops/shared";
import { colRef, docRef } from "@/lib/data";
import { useCollection, useDocument } from "@/lib/hooks";
import type { ClientDoc, FinancialDoc, JobDoc, LocationDoc } from "@/lib/types-web";
import { ClientForm } from "@/components/forms/ClientForm";
import { JobForm } from "@/components/forms/JobForm";
import { Empty, Modal, StatusBadge, toast } from "@/components/ui";

function ClientDetail({ id, clients }: { id: string; clients: ClientDoc[] }) {
  const client = useDocument<ClientDoc>(docRef("clients", id), `client-${id}`);
  const ref = docRef("clients", id);
  const locs = useCollection<LocationDoc>(query(colRef("locations"), where("Client_ID", "==", ref)), `locs-${id}`);
  const jobs = useCollection<JobDoc>(query(colRef("jobs"), where("Client_ID", "==", ref), orderBy("Scheduled_Date", "desc")), `cjobs-${id}`);
  const fins = useCollection<FinancialDoc>(query(colRef("financials"), where("Client_ID", "==", ref)), `cfins-${id}`);
  const [edit, setEdit] = useState(false);
  const [newJob, setNewJob] = useState(false);
  const c = client.data;
  if (!c) return <Empty>Loading…</Empty>;
  const unpaid = fins.data.filter((f) => f.Status !== "Paid" && f.Status !== "Draft").reduce((s, f) => s + (f.Balance_Due || 0), 0);

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold">{c.Full_Name || "(no name)"}</h2>
            <p className="text-sm text-slate-600">{c.Company_Name}</p>
            <p className="text-sm"><a href={`tel:${c.Phone_Number}`} className="text-brand-600">{c.Phone_Number}</a> · {c.Email || "no email"}</p>
            <p className="text-xs text-slate-500">Source: {c.Lead_Source} {c.QuickBooks_Customer_ID && `· QBO customer ${c.QuickBooks_Customer_ID}`}</p>
          </div>
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => setEdit(true)}>Edit</button>
            <button className="btn-primary" onClick={() => setNewJob(true)}>+ Job</button>
          </div>
        </div>
        <div className="mt-3 text-sm">Outstanding balance: <strong>{formatMoney(unpaid)}</strong></div>
      </div>
      <div className="card p-4">
        <h3 className="mb-2 font-medium">Locations</h3>
        <ul className="divide-y text-sm">
          {locs.data.map((l) => (
            <li key={l.id} className="flex items-start justify-between py-2">
              <div>
                <span className="badge mr-2 bg-slate-100">{l.Label}</span>{l.Full_Address}
                {l.Access_Notes && <div className="text-xs text-amber-800">Access: {l.Access_Notes}</div>}
              </div>
              <button className="text-xs text-slate-400 hover:text-red-600" onClick={async () => { if (confirm("Delete location?")) { await deleteDoc(docRef("locations", l.id)); toast("Deleted"); } }}>Delete</button>
            </li>
          ))}
          {!locs.data.length && <li className="py-2 text-slate-500">No locations yet — add one via Edit.</li>}
        </ul>
      </div>
      <div className="card p-4">
        <h3 className="mb-2 font-medium">Jobs</h3>
        <ul className="divide-y text-sm">
          {jobs.data.map((j) => (
            <li key={j.id} className="flex items-center justify-between py-2">
              <span>{j.Scheduled_Date || "Not scheduled"} · {j.Service_Type} {j.At_Risk_Flag && <span className="badge bg-red-100 text-red-700">At risk</span>}</span>
              <span className="flex items-center gap-2"><StatusBadge status={j.Status} /><Link className="text-brand-600 hover:underline" href={`/board?${j.Scheduled_Date ? `date=${j.Scheduled_Date}&` : ""}job=${j.id}`}>Open</Link></span>
            </li>
          ))}
          {!jobs.data.length && <li className="py-2 text-slate-500">No jobs.</li>}
        </ul>
      </div>
      <Modal open={edit} onClose={() => setEdit(false)} title="Edit client"><ClientForm client={c} onSaved={() => { setEdit(false); toast("Saved"); }} /></Modal>
      <Modal open={newJob} onClose={() => setNewJob(false)} title="New job" wide><JobForm clients={clients} defaultClientId={id} onSaved={() => { setNewJob(false); toast("Job created"); }} /></Modal>
    </div>
  );
}

function Clients() {
  const params = useSearchParams();
  const router = useRouter();
  const sel = params.get("id");
  const clients = useCollection<ClientDoc>(colRef("clients"), "clients");
  const [q, setQ] = useState("");
  const [create, setCreate] = useState(false);
  const list = useMemo(() => {
    const s = q.toLowerCase();
    return clients.data
      .filter((c) => !s || [c.Full_Name, c.Company_Name, c.Phone_Number, c.Email].some((v) => v?.toLowerCase().includes(s)))
      .sort((a, b) => (b.Created_At?.toMillis() ?? 0) - (a.Created_At?.toMillis() ?? 0));
  }, [clients.data, q]);

  return (
    <div className="flex gap-4 p-4">
      <aside className="card w-80 shrink-0">
        <div className="flex gap-2 border-b p-3">
          <input className="input" placeholder="Filter…" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn-primary shrink-0" onClick={() => setCreate(true)}>+ New</button>
        </div>
        <div className="max-h-[calc(100dvh-10rem)] overflow-y-auto">
          {list.map((c) => (
            <button key={c.id} onClick={() => router.replace(`/board/clients?id=${c.id}`)} className={`block w-full border-b px-3 py-2 text-left text-sm hover:bg-slate-50 ${sel === c.id ? "bg-brand-50" : ""}`}>
              <div className="font-medium">{c.Full_Name || c.Phone_Number}</div>
              <div className="text-xs text-slate-500">{c.Company_Name} {c.Lead_Source && `· ${c.Lead_Source}`}</div>
            </button>
          ))}
          {!clients.loading && !list.length && <Empty>No clients.</Empty>}
        </div>
      </aside>
      <section className="min-w-0 flex-1">{sel ? <ClientDetail id={sel} clients={clients.data} /> : <Empty>Select a client</Empty>}</section>
      <Modal open={create} onClose={() => setCreate(false)} title="New client">
        <ClientForm onSaved={(id) => { setCreate(false); router.replace(`/board/clients?id=${id}`); }} />
      </Modal>
    </div>
  );
}

export default function ClientsPage() {
  return (
    <Suspense>
      <Clients />
    </Suspense>
  );
}
