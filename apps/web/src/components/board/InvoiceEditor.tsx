"use client";
import { useEffect, useState } from "react";
import { addDoc, limit, query, updateDoc, where } from "firebase/firestore";
import { formatMoney, lineItemsTotal, round2, type LineItem } from "@ops/shared";
import { colRef, docRef, errorMessage, ts } from "@/lib/data";
import { useCollection } from "@/lib/hooks";
import type { FinancialDoc, JobDoc } from "@/lib/types-web";
import { ErrorText, toast } from "../ui";

const STATUS_CLS: Record<string, string> = {
  Draft: "bg-slate-100 text-slate-700",
  Approved: "bg-sky-100 text-sky-800",
  Unpaid: "bg-amber-100 text-amber-800",
  Paid: "bg-emerald-100 text-emerald-800",
};

export function InvoiceEditor({ job }: { job: JobDoc }) {
  const fins = useCollection<FinancialDoc>(query(colRef("financials"), where("Job_ID", "==", docRef("jobs", job.id)), limit(1)), `inv-${job.id}`);
  const fin = fins.data[0];
  const [lines, setLines] = useState<LineItem[]>([]);
  const [deposit, setDeposit] = useState("0");
  const [due, setDue] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (fin) {
      setLines(fin.Line_Items ?? []);
      setDeposit(String(fin.Deposit_Paid ?? 0));
      setDue(fin.Due_Date ? fin.Due_Date.toDate().toISOString().slice(0, 10) : "");
    } else {
      setLines([{ description: `${job.Service_Type} service`, quantity: job.Estimated_Duration_Hours || 1, unitPrice: 0 }]);
    }
  }, [fin?.id, fin?.Line_Items, fin?.Deposit_Paid, job.Service_Type, job.Estimated_Duration_Hours]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = lineItemsTotal(lines);
  const balance = round2(total - (Number(deposit) || 0));
  const locked = !!fin && fin.Status !== "Draft";

  async function save(status?: "Approved") {
    setBusy(true);
    setErr("");
    try {
      const data = {
        Line_Items: lines.filter((l) => l.description.trim()),
        Total_Amount: total,
        Deposit_Paid: Number(deposit) || 0,
        Balance_Due: balance,
        Due_Date: due ? ts(new Date(due + "T12:00:00")) : null,
        ...(status ? { Status: status } : {}),
      };
      if (fin) await updateDoc(docRef("financials", fin.id), data);
      else
        await addDoc(colRef("financials"), {
          Client_ID: job.Client_ID,
          Job_ID: docRef("jobs", job.id),
          Status: status ?? "Draft",
          QuickBooks_Invoice_ID: null,
          QuickBooks_Payment_Link: null,
          ...data,
        });
      toast(status ? "Approved — creating QuickBooks invoice…" : "Quote saved");
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const upd = (i: number, k: keyof LineItem, v: string) =>
    setLines(lines.map((l, j) => (j === i ? { ...l, [k]: k === "description" ? v : Number(v) } : l)));

  return (
    <div className="space-y-3">
      {fin && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className={`badge ${STATUS_CLS[fin.Status]}`}>{fin.Status}</span>
          {fin.QuickBooks_Invoice_ID && <span className="text-slate-500">QBO #{fin.QuickBooks_Invoice_ID}</span>}
          {fin.QuickBooks_Payment_Link && <a className="text-brand-600 underline" href={fin.QuickBooks_Payment_Link} target="_blank" rel="noreferrer">Payment link</a>}
        </div>
      )}
      {fin?.QuickBooks_Sync_Error && <ErrorText>QuickBooks: {fin.QuickBooks_Sync_Error}</ErrorText>}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-500">
            <th className="pb-1">Description</th><th className="w-16 pb-1">Qty</th><th className="w-24 pb-1">Price</th><th className="w-20 pb-1 text-right">Amount</th><th className="w-6" />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td className="pr-1 pb-1"><input className="input py-1" disabled={locked} value={l.description} onChange={(e) => upd(i, "description", e.target.value)} /></td>
              <td className="pr-1 pb-1"><input className="input py-1" disabled={locked} type="number" step="0.25" value={l.quantity} onChange={(e) => upd(i, "quantity", e.target.value)} /></td>
              <td className="pr-1 pb-1"><input className="input py-1" disabled={locked} type="number" step="0.01" value={l.unitPrice} onChange={(e) => upd(i, "unitPrice", e.target.value)} /></td>
              <td className="pb-1 text-right tabular-nums">{formatMoney(l.quantity * l.unitPrice)}</td>
              <td>{!locked && <button className="px-1 text-slate-400 hover:text-red-600" onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!locked && <button className="btn-ghost py-1 text-xs" onClick={() => setLines([...lines, { description: "", quantity: 1, unitPrice: 0 }])}>+ Line item</button>}
      <div className="grid grid-cols-2 gap-2 text-sm">
        <label className="label col-span-1">Deposit paid<input className="input mt-1" disabled={locked} type="number" step="0.01" value={deposit} onChange={(e) => setDeposit(e.target.value)} /></label>
        <label className="label col-span-1">Due date<input className="input mt-1" disabled={locked} type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
      </div>
      <div className="space-y-1 rounded-md bg-slate-50 p-3 text-sm">
        <div className="flex justify-between"><span>Total</span><span className="tabular-nums">{formatMoney(total)}</span></div>
        <div className="flex justify-between font-medium"><span>Balance due</span><span className="tabular-nums">{formatMoney(fin && locked ? fin.Balance_Due : balance)}</span></div>
      </div>
      <ErrorText>{err}</ErrorText>
      {!locked && (
        <div className="flex gap-2">
          <button className="btn-secondary" disabled={busy} onClick={() => save()}>Save quote</button>
          <button className="btn-primary" disabled={busy || total <= 0} onClick={() => save("Approved")}>Approve → QuickBooks invoice</button>
        </div>
      )}
    </div>
  );
}
