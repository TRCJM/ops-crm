"use client";
import { useState } from "react";
import { addDoc, orderBy, query, serverTimestamp, where } from "firebase/firestore";
import { SERVICE_TYPES, formatDate, formatMoney, formatTime, toDateKey, type ServiceType, type Settings } from "@ops/shared";
import { useAuth } from "@/lib/auth";
import { colRef, docRef, errorMessage, ts } from "@/lib/data";
import { useCollection, useDocument } from "@/lib/hooks";
import type { ClientDoc, FinancialDoc, JobDoc, LocationDoc } from "@/lib/types-web";
import { Guard } from "@/components/Guard";
import { Empty, ErrorText, Field, Modal, StatusBadge, Toaster, toast } from "@/components/ui";

function RequestService({ clientId, client, onDone }: { clientId: string; client: ClientDoc | null; onDone: () => void }) {
  const clientRef = docRef("clients", clientId);
  const locs = useCollection<LocationDoc>(query(colRef("locations"), where("Client_ID", "==", clientRef)), `plocs-${clientId}`);
  const [f, setF] = useState({ service: "Commercial Cleaning" as ServiceType, locationId: "", newAddress: "", destAddress: "", date: "", notes: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      let locationId = f.locationId;
      let address = locs.data.find((l) => l.id === locationId)?.Full_Address ?? "";
      if (!locationId) {
        if (!f.newAddress.trim()) throw new Error("Please choose or enter a service address.");
        locationId = (await addDoc(colRef("locations"), { Client_ID: clientRef, Label: f.service === "Moving" ? "Origin" : "Site", Full_Address: f.newAddress.trim(), Coordinates: null, Access_Notes: "" })).id;
        address = f.newAddress.trim();
      }
      let destId: string | null = null;
      if (f.service === "Moving" && f.destAddress.trim())
        destId = (await addDoc(colRef("locations"), { Client_ID: clientRef, Label: "Destination", Full_Address: f.destAddress.trim(), Coordinates: null, Access_Notes: "" })).id;
      await addDoc(colRef("jobs"), {
        Client_ID: clientRef,
        Location_ID: docRef("locations", locationId),
        Destination_Location_ID: destId ? docRef("locations", destId) : null,
        Service_Type: f.service,
        Assigned_Crew: [],
        Scheduled_Date: "",
        Arrival_Window_Start: null,
        Arrival_Window_End: null,
        Estimated_Duration_Hours: 2,
        Status: "Unassigned",
        Requested_Timeline: f.date ? ts(new Date(f.date + "T09:00:00")) : ts(new Date()),
        Requires_Detailed_Photos: false,
        Job_Notes: f.notes,
        Checklist: [],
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
        Location_Address: address,
        Requested_Via: "Portal",
        Created_At: serverTimestamp(),
      });
      onDone();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field label="Service">
        <select className="input" value={f.service} onChange={(e) => setF({ ...f, service: e.target.value as ServiceType })}>
          {SERVICE_TYPES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </Field>
      <Field label={f.service === "Moving" ? "Moving from" : "Service address"}>
        <select className="input" value={f.locationId} onChange={(e) => setF({ ...f, locationId: e.target.value })}>
          <option value="">New address…</option>
          {locs.data.map((l) => <option key={l.id} value={l.id}>{l.Label}: {l.Full_Address}</option>)}
        </select>
      </Field>
      {!f.locationId && <input className="input" placeholder="Street, city, state" value={f.newAddress} onChange={(e) => setF({ ...f, newAddress: e.target.value })} />}
      {f.service === "Moving" && <Field label="Moving to"><input className="input" placeholder="Destination address" value={f.destAddress} onChange={(e) => setF({ ...f, destAddress: e.target.value })} /></Field>}
      <Field label="Preferred date"><input className="input" type="date" min={toDateKey(new Date())} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
      <Field label="Details"><textarea className="input" rows={3} placeholder="Size of space, items, special requests…" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <ErrorText>{err}</ErrorText>
      <button className="btn-primary w-full" disabled={busy}>{busy ? "Sending…" : "Submit request"}</button>
    </form>
  );
}

function Portal() {
  const { clientId, signOut } = useAuth();
  const id = clientId!;
  const ref = docRef("clients", id);
  const client = useDocument<ClientDoc>(ref, `pc-${id}`);
  const settings = useDocument<Settings>(docRef("system", "settings"), "settings");
  const jobs = useCollection<JobDoc>(query(colRef("jobs"), where("Client_ID", "==", ref), orderBy("Scheduled_Date", "desc")), `pj-${id}`);
  const fins = useCollection<FinancialDoc>(query(colRef("financials"), where("Client_ID", "==", ref)), `pf-${id}`);
  const [requesting, setRequesting] = useState(false);

  const invoices = fins.data.filter((f) => f.Status !== "Draft");
  const unpaid = invoices.filter((f) => f.Status !== "Paid" && (f.Balance_Due || 0) > 0);
  const totalUnpaid = unpaid.reduce((s, f) => s + (f.Balance_Due || 0), 0);
  const payLink = unpaid.find((f) => f.QuickBooks_Payment_Link)?.QuickBooks_Payment_Link;
  const today = toDateKey(new Date());
  const upcoming = jobs.data.filter((j) => j.Status !== "Completed" && (!j.Scheduled_Date || j.Scheduled_Date >= today)).reverse();
  const past = jobs.data.filter((j) => j.Status === "Completed" || (j.Scheduled_Date && j.Scheduled_Date < today));

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b bg-white">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-4 py-3">
          <span className="font-semibold text-brand-700">{settings.data?.Business_Name || "Client Portal"}</span>
          <span className="hidden text-sm text-slate-500 sm:inline">{client.data?.Full_Name}</span>
          <button className="btn-primary ml-auto" onClick={() => setRequesting(true)} data-testid="request-service">+ Request New Service</button>
          <button className="btn-ghost text-xs" onClick={signOut}>Sign out</button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 p-4">
        <section className={`card flex flex-wrap items-center justify-between gap-3 p-5 ${totalUnpaid > 0 ? "border-amber-300 bg-amber-50" : "bg-emerald-50"}`} data-testid="balance-banner">
          <div>
            <div className="text-sm text-slate-600">Total unpaid balance</div>
            <div className="text-3xl font-semibold tabular-nums">{formatMoney(totalUnpaid)}</div>
            {unpaid.length > 1 && <div className="text-xs text-slate-500">across {unpaid.length} invoices</div>}
          </div>
          {totalUnpaid > 0 && payLink ? (
            <a className="btn-primary btn-lg" href={payLink} target="_blank" rel="noreferrer">Pay now</a>
          ) : totalUnpaid > 0 ? (
            <span className="text-sm text-slate-600">Payment link coming soon — contact us to pay.</span>
          ) : (
            <span className="text-sm text-emerald-700">You&apos;re all paid up. Thank you!</span>
          )}
        </section>

        <section>
          <h2 className="mb-2 font-semibold">Upcoming service</h2>
          <div className="card divide-y">
            {upcoming.map((j) => (
              <div key={j.id} className="flex items-center justify-between p-3 text-sm">
                <div>
                  <div className="font-medium">{j.Service_Type}</div>
                  <div className="text-slate-600">
                    {j.Scheduled_Date ? formatDate(new Date(j.Scheduled_Date + "T12:00:00")) : "Awaiting scheduling"}
                    {j.Arrival_Window_Start && ` · arrival ${formatTime(j.Arrival_Window_Start.toDate())}${j.Arrival_Window_End ? `–${formatTime(j.Arrival_Window_End.toDate())}` : ""}`}
                  </div>
                  {j.Location_Address && <div className="text-xs text-slate-500">{j.Location_Address}</div>}
                </div>
                <StatusBadge status={j.Status} />
              </div>
            ))}
            {!jobs.loading && !upcoming.length && <Empty>No upcoming jobs. Need something? Use “Request New Service”.</Empty>}
          </div>
        </section>

        <section>
          <h2 className="mb-2 font-semibold">Invoices</h2>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
                <tr><th className="p-2">Invoice</th><th className="p-2">Due</th><th className="p-2 text-right">Total</th><th className="p-2 text-right">Balance</th><th className="p-2">Status</th><th className="p-2" /></tr>
              </thead>
              <tbody className="divide-y">
                {invoices.map((f) => (
                  <tr key={f.id}>
                    <td className="p-2">{f.QuickBooks_Invoice_ID ? `#${f.QuickBooks_Invoice_ID}` : f.id.slice(0, 6)}</td>
                    <td className="p-2">{f.Due_Date ? formatDate(f.Due_Date.toDate()) : "—"}</td>
                    <td className="p-2 text-right tabular-nums">{formatMoney(f.Total_Amount || 0)}</td>
                    <td className="p-2 text-right tabular-nums">{formatMoney(f.Balance_Due || 0)}</td>
                    <td className="p-2"><span className={`badge ${f.Status === "Paid" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{f.Status}</span></td>
                    <td className="p-2">{f.Status !== "Paid" && f.QuickBooks_Payment_Link && <a className="text-brand-600 underline" href={f.QuickBooks_Payment_Link} target="_blank" rel="noreferrer">Pay</a>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!fins.loading && !invoices.length && <Empty>No invoices yet.</Empty>}
          </div>
        </section>

        <section>
          <h2 className="mb-2 font-semibold">Past service</h2>
          <div className="card divide-y">
            {past.map((j) => (
              <div key={j.id} className="flex items-center justify-between p-3 text-sm">
                <span>{j.Scheduled_Date ? formatDate(new Date(j.Scheduled_Date + "T12:00:00")) : "—"} · {j.Service_Type}</span>
                <StatusBadge status={j.Status} />
              </div>
            ))}
            {!jobs.loading && !past.length && <Empty>No past jobs.</Empty>}
          </div>
        </section>
      </main>

      <Modal open={requesting} onClose={() => setRequesting(false)} title="Request new service">
        <RequestService clientId={id} client={client.data} onDone={() => { setRequesting(false); toast("Request sent — we'll be in touch shortly!"); }} />
      </Modal>
      <Toaster />
    </div>
  );
}

export default function PortalPage() {
  return (
    <Guard roles={["Client"]} loginPath="/portal/login">
      <Portal />
    </Guard>
  );
}
